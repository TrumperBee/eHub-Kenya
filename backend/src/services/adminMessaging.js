// Shared admin -> buyer/seller support messaging.
//
// Both the Super Admin Command Center and the Marketplace Admin Control Centre
// send through POST /api/admin/messages, which calls this service. On every
// send it:
//   1. validates recipient, optional order reference, body (max 500 chars)
//   2. enforces 20 messages per admin per rolling fixed hour window
//   3. stores adminMessages/{id} exactly as the user Inbox reads it
//   4. writes an in-app notification to users/{toUid}/notifications
//   5. sends a web push + Resend email (both best-effort after the write)
//
// Messages always show as "eHub Market Support", never the admin's own name.

const { admin, adminDb } = require('./firebaseAdmin');
const { sendPushToUser } = require('./pushService');
const { sendAdminSupportMessageEmail, getUserEmail } = require('./emailService');
const {
  FROM_NAME,
  RATE_LIMIT_MAX,
  validateBody,
  resolveRecipientRole,
  normalizeOrderId,
  normalizeUid,
  shortOrderId,
  shortPreview,
  evaluateRateLimit,
  buildAdminMessageRecord,
  buildSupportNotification,
} = require('./adminMessagingHelpers');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function consumeRateLimit(actorUid, nowMs) {
  const ref = adminDb.doc(`adminMessageRateLimits/${actorUid}`);
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : {};
    const windowStartMs =
      data.windowStart && typeof data.windowStart.toMillis === 'function'
        ? data.windowStart.toMillis()
        : Number.isFinite(Number(data.windowStartMs))
          ? Number(data.windowStartMs)
          : null;
    const result = evaluateRateLimit({
      windowStartMs,
      count: data.count,
      nowMs,
      limit: RATE_LIMIT_MAX,
    });
    if (!result.allowed) {
      const err = httpError(
        429,
        `Message limit reached. You can send up to ${RATE_LIMIT_MAX} messages per hour.`
      );
      err.retryAfterMs = result.retryAfterMs;
      throw err;
    }
    tx.set(ref, {
      windowStart: admin.firestore.Timestamp.fromMillis(result.windowStartMs),
      count: result.count,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

function actorRoleOf(actor = {}) {
  return actor.role === 'superAdmin' ? 'superAdmin' : 'marketplaceAdmin';
}

async function sendAdminMessage({
  actor = {},
  toUid,
  recipientRole,
  orderId,
  body,
} = {}) {
  if (!actor || !actor.uid) throw httpError(401, 'Admin access required');

  const recipientUid = normalizeUid(toUid);
  if (!recipientUid) throw httpError(400, 'A valid recipient is required.');

  const bodyCheck = validateBody(body);
  if (!bodyCheck.ok) throw httpError(400, bodyCheck.error);
  const cleanBody = bodyCheck.body;

  const orderCheck = normalizeOrderId(orderId);
  if (!orderCheck.ok) throw httpError(400, orderCheck.error);
  const cleanOrderId = orderCheck.orderId;

  const recipientSnap = await adminDb.doc(`users/${recipientUid}`).get();
  if (!recipientSnap.exists) throw httpError(404, 'Recipient not found.');
  const recipient = recipientSnap.data() || {};

  let order = null;
  if (cleanOrderId) {
    const orderSnap = await adminDb.doc(`orders/${cleanOrderId}`).get();
    if (!orderSnap.exists) throw httpError(404, 'Order not found.');
    order = orderSnap.data() || {};
  }

  const roleCheck = resolveRecipientRole({
    order,
    toUid: recipientUid,
    requestedRole: recipientRole,
  });
  if (!roleCheck.ok) throw httpError(400, roleCheck.error);
  const finalRole = roleCheck.role;

  const recipientName =
    recipient.displayName || recipient.username || recipient.email || '';
  const orderShortId = cleanOrderId ? shortOrderId(cleanOrderId) : '';
  const orderTitle = order ? String(order.listingTitle || '') : '';
  const fromRole = actorRoleOf(actor);

  // Count only messages that pass validation so a rejected request never
  // consumes an admin's hourly allowance.
  await consumeRateLimit(actor.uid, Date.now());

  const messageRef = adminDb.collection('adminMessages').doc();
  const messageId = messageRef.id;
  const createdAt = admin.firestore.FieldValue.serverTimestamp();
  const record = buildAdminMessageRecord({
    toUid: recipientUid,
    fromRole,
    body: cleanBody,
    orderId: cleanOrderId,
    orderShortId,
    recipientRole: finalRole,
    senderUid: actor.uid,
    recipientName,
    orderTitle,
  });

  await messageRef.set({ ...record, createdAt });

  const delivery = {
    notification: false,
    push: { sent: 0, failed: 0, removed: 0 },
    email: { status: 'skipped' },
  };

  // Best effort from here on: the message is safely stored and must still
  // return success if notification, push or email delivery has a problem.
  try {
    await adminDb
      .collection('users')
      .doc(recipientUid)
      .collection('notifications')
      .doc(messageId)
      .set({
        ...buildSupportNotification({
          messageId,
          toUid: recipientUid,
          orderId: cleanOrderId,
          body: cleanBody,
          orderShortId,
        }),
        createdAt,
      });
    delivery.notification = true;
  } catch (err) {
    console.error(`Admin message notification failed for ${messageId}:`, err.message);
  }

  const emailPromise = (async () => {
    try {
      const email = await getUserEmail(recipientUid);
      return await sendAdminSupportMessageEmail({
        messageId,
        uid: recipientUid,
        to: email,
        name: recipientName,
        body: cleanBody,
        orderId: cleanOrderId || null,
        orderShortId,
        recipientRole: finalRole,
      });
    } catch (err) {
      console.error(`Admin message email failed for ${messageId}:`, err.message);
      return { status: 'failed' };
    }
  })();

  const pushPromise = (async () => {
    try {
      return await sendPushToUser(recipientUid, {
        title: `New message from ${FROM_NAME}`,
        body: shortPreview(cleanBody, 120),
        url: cleanOrderId ? `/orders/${cleanOrderId}` : '/inbox',
      });
    } catch (err) {
      console.error(`Admin message push failed for ${messageId}:`, err.message);
      return { sent: 0, failed: 1, removed: 0 };
    }
  })();

  const [emailResult, pushResult] = await Promise.all([emailPromise, pushPromise]);
  delivery.email = emailResult || { status: 'skipped' };
  delivery.push = pushResult || { sent: 0, failed: 0, removed: 0 };

  return {
    success: true,
    messageId,
    toUid: recipientUid,
    recipientRole: finalRole,
    recipientName,
    orderId: cleanOrderId || null,
    orderShortId,
    orderTitle,
    fromRole,
    fromName: FROM_NAME,
    body: cleanBody,
    createdAt: new Date().toISOString(),
    delivery,
  };
}

module.exports = { sendAdminMessage };
