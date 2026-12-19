const crypto = require('crypto');
const { admin, adminDb } = require('../services/firebaseAdmin');
const { reconcileAsync } = require('../services/statsRecoService');
const { canonicalStatus, assertValidTransition } = require('../services/orderStateMachine');
const {
  sendSellerCredentialsSubmittedEmail,
  sendBuyerCredentialsReadyEmail,
  sendBuyerHandoverDoneEmail,
  sendOrderCompletedEmail,
  sendAdminPayoutRequiredEmail,
  sendOrderRefundedEmail,
  sendDisputeRaisedEmail,
  sendDisputeResolvedEmail,
} = require('../services/emailService');
const { sendPushToUser } = require('../services/pushService');
const { logAction } = require('../services/auditLog');
const { sellerPayout } = require('../utils/payouts');
const { getPlatformFeePercent } = require('../services/adminData');
const { sellerCompletedSalePatch } = require('../services/sellerSalesCount');
const {
  HANDOVER_STAGES,
  MAX_DISPUTE_EVIDENCE,
  MAX_DISPUTE_REPLY_LENGTH,
  buildHandoverStageUpdate,
  normalizeHandoverStage,
  hasReachedStage,
  isValidDisputeReason,
  disputeReasonLabel,
  sanitizeEvidenceUrls,
  stageIndex,
} = require('../services/handoverStages');

const {
  verificationDeadlineAfter,
  verificationStartMs,
  verificationStatusAt,
  verificationDeadlineMs,
} = require('../services/verificationWindow');

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'ochiengv250@gmail.com';

const sellerCompletedSaleUpdate = () => sellerCompletedSalePatch({
  increment: (value) => admin.firestore.FieldValue.increment(value),
  serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
});

const serverTimestamp = () => admin.firestore.FieldValue.serverTimestamp();
const nowTimestamp = () => admin.firestore.Timestamp.now();

function httpError(status, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.extra = extra;
  return err;
}

function errorResponse(res, err, fallbackMessage) {
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) console.error(`${fallbackMessage}:`, err);
  return res.status(status).json({
    success: false,
    error: status >= 500 ? (err && err.message) || fallbackMessage : err.message,
    ...(err && err.extra ? err.extra : {}),
  });
}

// Canonical eligibility for each actor action. Legacy statuses are read through
// canonicalStatus() (old orders keep working), and every write below is also
// guarded by assertValidTransition() so the state machine is the single source
// of truth for what can happen next.
const canRelease = (status) => canonicalStatus(status) === 'credentials_submitted';

const canDispute = (status) =>
  ['awaiting_seller_delivery', 'credentials_submitted'].includes(canonicalStatus(status));

const canDeliver = (status) =>
  ['awaiting_seller_delivery', 'credentials_submitted'].includes(canonicalStatus(status));

const HANDOVER_PARTY_ROLES = new Set(['buyer', 'seller']);

/**
 * Whether a stage was explicitly recorded on the order (handoverStage or the
 * handoverStages map). Unlike hasReachedStage(), this does not infer stages
 * from legacy status fields, so a legacy order that predates handoverStage
 * still gets its first explicit stage written.
 */
function hasRecordedStage(order, stage) {
  const target = stageIndex(stage);
  let best = order && HANDOVER_STAGES.includes(order.handoverStage) ? order.handoverStage : '';
  const map = order && order.handoverStages && typeof order.handoverStages === 'object'
    ? order.handoverStages
    : {};
  HANDOVER_STAGES.forEach((candidate) => {
    const entry = map[candidate];
    if (entry && entry.at && stageIndex(candidate) > stageIndex(best)) best = candidate;
  });
  return stageIndex(best) >= target;
}

async function createNotification({ userId, title, message, type, orderId }) {
  try {
    if (!userId) return;
    await adminDb.collection('notifications').add({
      userId,
      title,
      message,
      type,
      orderId: orderId || null,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('Notification error:', err);
  }
}

async function getAdminUserId() {
  try {
    const user = await admin.auth().getUserByEmail(ADMIN_EMAIL);
    return user.uid || null;
  } catch {
    return null;
  }
}

function sellerActor(order, userId) {
  return {
    uid: userId,
    role: 'seller',
    name: order.sellerDisplayName || 'Seller',
  };
}

function buyerActor(order, userId) {
  return {
    uid: userId,
    role: 'buyer',
    name: order.buyerDisplayName || 'Buyer',
  };
}

async function pushOrderSystemMessage(orderId, content) {
  await adminDb.collection('orders').doc(orderId).collection('messages').add({
    senderId: 'system',
    senderDisplayName: 'eFootball Hub Kenya',
    senderRole: 'system',
    messageType: 'system',
    content,
    text: content,
    createdAt: serverTimestamp(),
  }).catch((err) => console.error('Order system message error:', err));
}

/**
 * Side effects after the seller shares the login (WhatsApp tap or optional
 * on-site credentials form). Idempotent emails are guarded inside emailService;
 * the share-login action itself is idempotent in its transaction.
 */
async function notifyLoginShared(order, orderId) {
  const listingTitle = order.listingTitle || 'your purchase';
  const emailOrder = { ...order, id: orderId };

  await pushOrderSystemMessage(
    orderId,
    'Seller has shared the login details. Buyer: log in and change the email and password. If Konami asks for a code, the seller receives it by email and sends it to you.'
  );

  await createNotification({
    userId: order.buyerId,
    title: 'Login Details Shared',
    message: `The seller shared the login details for "${listingTitle}". Check the account, change the email and password, then tell the seller.`,
    type: 'order',
    orderId,
  });

  await Promise.allSettled([
    sendSellerCredentialsSubmittedEmail(emailOrder),
    sendBuyerCredentialsReadyEmail(emailOrder),
    sendPushToUser(order.buyerId, {
      title: 'Login Details Shared',
      body: 'Check the account, change the email and password, then tell the seller.',
      url: `/orders/${orderId}`,
    }),
  ]);
}

async function release(req, res) {
  try {
    const { orderId } = req.body;
    const userId = req.user.uid;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();

    if (order.buyerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the buyer can release escrow' });
    }

    if (!canRelease(order.status)) {
      return res.status(400).json({ success: false, error: 'Order is not in a releasable state' });
    }
    // The 30-minute inspection window must have been started by the seller's
    // "Handover done" tap before the buyer can complete the order.
    if (verificationStartMs(order) == null) {
      return res.status(400).json({
        success: false,
        error: 'The seller must tap Handover done before you can confirm the handover.',
      });
    }

    assertValidTransition(order.status, 'completed');

    await orderRef.update({
      status: 'completed',
      escrowStatus: 'released',
      payoutStatus: order.payoutStatus === 'paid' ? 'paid' : 'payout_pending_admin_manual',
      buyerConfirmedReceipt: true,
      completedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (order.listingId) {
      await adminDb.collection('listings').doc(order.listingId).update({
        status: 'sold',
        reservedById: admin.firestore.FieldValue.delete(),
        reservedAt: admin.firestore.FieldValue.delete(),
        updatedAt: serverTimestamp(),
      });
    }

    if (order.sellerId) {
      await adminDb.collection('users').doc(order.sellerId).update(sellerCompletedSaleUpdate());
    }

    reconcileAsync(); // order completed -> sales/transactions counters refresh

    const messagesRef = orderRef.collection('messages');
    await messagesRef.add({
      senderId: 'system',
      senderDisplayName: 'System',
      senderRole: 'system',
      messageType: 'system',
      content: 'Buyer has confirmed receipt. Transaction complete. Escrow released.',
      text: 'Buyer has confirmed receipt. Transaction complete. Escrow released.',
      createdAt: serverTimestamp(),
    });

    await createNotification({
      userId: order.sellerId,
      title: 'Payment Released',
      message: `The buyer confirmed receipt for "${order.listingTitle || 'your listing'}". Your KES ${order.amount} payment has been released.`,
      type: 'payment',
      orderId,
    });

    // Trusted event: escrow released by the buyer. Never blocks the workflow.
    const emailOrder = { ...order, id: orderId };
    await sendOrderCompletedEmail(emailOrder);
    // Admin must pay the seller manually — alert the operator.
    await sendAdminPayoutRequiredEmail(emailOrder);

    const feePercent = await getPlatformFeePercent();
    await sendPushToUser(order.sellerId, {
      title: 'Payment Released',
      body: `KES ${sellerPayout(order.amount, feePercent).toLocaleString('en-KE')} will be sent to you shortly`,
      url: '/transfer-room',
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Escrow release error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * POST /api/escrow/handover/share-login — SELLER taps "I have shared the login
 * details". Records the seller_shared_login stage (timestamp + actor) and moves
 * the order from awaiting_seller_delivery to credentials_submitted. Idempotent.
 */
async function shareLogin(req, res) {
  try {
    const { orderId } = req.body || {};
    const userId = req.user.uid;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.sellerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the seller can share the login details' });
    }

    const status = canonicalStatus(order.status);
    if (!canDeliver(order.status)) {
      return res.status(400).json({
        success: false,
        error: status === 'disputed'
          ? 'This order is in dispute. Wait for the admin review.'
          : 'This order cannot accept login details in its current state',
      });
    }

    let result = null;
    let firstShare = false;

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) throw httpError(404, 'Order not found');
      const fresh = snap.data();
      if (fresh.sellerId !== userId) {
        throw httpError(403, 'Only the seller can share the login details');
      }
      const freshStatus = canonicalStatus(fresh.status);
      if (!canDeliver(fresh.status)) {
        throw httpError(400, 'This order cannot accept login details in its current state');
      }

      const alreadyRecorded =
        freshStatus === 'credentials_submitted' && hasRecordedStage(fresh, 'seller_shared_login');
      if (alreadyRecorded) {
        result = { handoverStage: normalizeHandoverStage(fresh), alreadyShared: true };
        return;
      }

      const now = nowTimestamp();
      const stage = buildHandoverStageUpdate(
        fresh,
        'seller_shared_login',
        sellerActor(fresh, userId),
        now
      );
      const patch = {
        handoverStage: stage.handoverStage,
        handoverStages: stage.handoverStages,
        sellerSharedLoginAt: fresh.sellerSharedLoginAt || now,
        credentialsSubmittedAt: fresh.credentialsSubmittedAt || now,
        sellerSharedLoginVia: fresh.sellerSharedLoginVia || 'whatsapp',
        updatedAt: serverTimestamp(),
      };

      if (freshStatus === 'awaiting_seller_delivery') {
        assertValidTransition(fresh.status, 'credentials_submitted');
        patch.status = 'credentials_submitted';
        firstShare = true;
      }

      tx.update(orderRef, patch);
      result = { handoverStage: stage.handoverStage, alreadyShared: Boolean(fresh.sellerSharedLoginAt) };
    });

    if (firstShare) {
      await notifyLoginShared(order, orderId);
    }

    return res.json({
      success: true,
      handoverStage: result.handoverStage,
      alreadyShared: !firstShare,
    });
  } catch (err) {
    return errorResponse(res, err, 'Share login error');
  }
}

/**
 * POST /api/escrow/handover/buyer-logged-in — BUYER optional stage: "I can
 * log in". Never blocks the seller from tapping Handover done.
 */
async function markBuyerLoggedIn(req, res) {
  return recordBuyerStage(req, res, 'buyer_logged_in');
}

/**
 * POST /api/escrow/handover/buyer-changed-credentials — BUYER optional stage:
 * "I changed the email and password". Never blocks Handover done.
 */
async function markBuyerChangedCredentials(req, res) {
  return recordBuyerStage(req, res, 'buyer_changed_credentials');
}

async function recordBuyerStage(req, res, stage) {
  try {
    const { orderId } = req.body || {};
    const userId = req.user.uid;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.buyerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the buyer can update this stage' });
    }

    const status = canonicalStatus(order.status);
    if (status === 'disputed') {
      return res.status(400).json({ success: false, error: 'This order is in dispute. Wait for the admin review.' });
    }
    if (status !== 'credentials_submitted') {
      return res.status(400).json({ success: false, error: 'The seller has not shared the login details yet' });
    }
    if (!hasReachedStage(order, 'seller_shared_login') && !order.delivery) {
      return res.status(400).json({ success: false, error: 'The seller has not shared the login details yet' });
    }

    const timestampField =
      stage === 'buyer_logged_in' ? 'buyerLoggedInAt' : 'buyerChangedCredentialsAt';

    let result = null;
    let advanced = false;

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) throw httpError(404, 'Order not found');
      const fresh = snap.data();
      if (fresh.buyerId !== userId) {
        throw httpError(403, 'Only the buyer can update this stage');
      }
      const freshStatus = canonicalStatus(fresh.status);
      if (freshStatus === 'disputed') {
        throw httpError(400, 'This order is in dispute. Wait for the admin review.');
      }
      if (freshStatus !== 'credentials_submitted') {
        throw httpError(400, 'The seller has not shared the login details yet');
      }
      if (hasRecordedStage(fresh, stage)) {
        result = { handoverStage: normalizeHandoverStage(fresh) };
        return;
      }

      const now = nowTimestamp();
      const stageUpdate = buildHandoverStageUpdate(fresh, stage, buyerActor(fresh, userId), now);
      tx.update(orderRef, {
        handoverStage: stageUpdate.handoverStage,
        handoverStages: stageUpdate.handoverStages,
        [timestampField]: fresh[timestampField] || now,
        updatedAt: serverTimestamp(),
      });
      advanced = true;
      result = { handoverStage: stageUpdate.handoverStage };
    });

    if (advanced) {
      const listingTitle = order.listingTitle || 'your listing';
      if (stage === 'buyer_logged_in') {
        await createNotification({
          userId: order.sellerId,
          title: 'Buyer Logged In',
          message: `The buyer confirmed they can log in to "${listingTitle}".`,
          type: 'order',
          orderId,
        });
      } else {
        await createNotification({
          userId: order.sellerId,
          title: 'Buyer Changed Credentials',
          message: `The buyer changed the email and password for "${listingTitle}". Tap Handover done when they confirm they are finished.`,
          type: 'order',
          orderId,
        });
      }
    }

    return res.json({ success: true, handoverStage: result.handoverStage });
  } catch (err) {
    return errorResponse(res, err, 'Handover stage error');
  }
}

/**
 * POST /api/escrow/handover/done — SELLER taps "Handover done". Starts the
 * 30-minute buyer inspection window (`verificationStartedAt` /
 * `verificationDeadline`) on the first call and notifies the buyer by push,
 * in-app notification and email. Idempotent: repeated calls never restart or
 * extend the window.
 */
async function handoverDone(req, res) {
  try {
    const { orderId } = req.body || {};
    const userId = req.user.uid;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.sellerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the seller can mark the handover done' });
    }

    const status = canonicalStatus(order.status);
    if (status === 'disputed') {
      return res.status(400).json({ success: false, error: 'This order is in dispute. Wait for the admin review.' });
    }
    if (status !== 'credentials_submitted') {
      return res.status(400).json({ success: false, error: 'Share the login details with the buyer before marking the handover done.' });
    }
    if (!hasReachedStage(order, 'seller_shared_login')) {
      return res.status(400).json({ success: false, error: 'Share the login details with the buyer before marking the handover done.' });
    }

    let result = null;
    let firstTime = false;

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) throw httpError(404, 'Order not found');
      const fresh = snap.data();
      if (fresh.sellerId !== userId) {
        throw httpError(403, 'Only the seller can mark the handover done');
      }
      const freshStatus = canonicalStatus(fresh.status);
      if (freshStatus === 'disputed') {
        throw httpError(400, 'This order is in dispute. Wait for the admin review.');
      }
      if (freshStatus !== 'credentials_submitted') {
        throw httpError(400, 'Share the login details with the buyer before marking the handover done.');
      }
      if (!hasReachedStage(fresh, 'seller_shared_login')) {
        throw httpError(400, 'Share the login details with the buyer before marking the handover done.');
      }

      const existingStart = verificationStartMs(fresh);
      if (existingStart != null) {
        // Window already started (repeat tap or legacy order): keep the
        // original boundaries verbatim and only record the stage marker.
        const existingEntryAt =
          (fresh.handoverStages && fresh.handoverStages.handover_done && fresh.handoverStages.handover_done.at) ||
          fresh.handoverDoneAt ||
          admin.firestore.Timestamp.fromMillis(existingStart);
        const stageUpdate = buildHandoverStageUpdate(
          fresh,
          'handover_done',
          sellerActor(fresh, userId),
          existingEntryAt
        );
        const deadline = verificationDeadlineMs(fresh) ?? verificationDeadlineAfter(existingStart);
        const patch = {
          handoverStage: stageUpdate.handoverStage,
          handoverStages: stageUpdate.handoverStages,
          updatedAt: serverTimestamp(),
        };
        if (!fresh.handoverDoneAt) patch.handoverDoneAt = existingEntryAt;
        tx.update(orderRef, patch);
        result = {
          verificationStartedAt: existingStart,
          verificationDeadline: deadline,
          alreadyDone: true,
        };
        return;
      }

      const now = nowTimestamp();
      const deadlineMs = verificationDeadlineAfter(now.toMillis());
      const deadline = admin.firestore.Timestamp.fromMillis(deadlineMs);
      const stageUpdate = buildHandoverStageUpdate(
        fresh,
        'handover_done',
        sellerActor(fresh, userId),
        now
      );
      tx.update(orderRef, {
        handoverStage: stageUpdate.handoverStage,
        handoverStages: stageUpdate.handoverStages,
        handoverDoneAt: now,
        verificationStartedAt: now,
        verificationDeadline: deadline,
        updatedAt: serverTimestamp(),
      });
      firstTime = true;
      result = {
        verificationStartedAt: now.toMillis(),
        verificationDeadline: deadlineMs,
        alreadyDone: false,
      };
    });

    if (firstTime) {
      const listingTitle = order.listingTitle || 'your purchase';
      await pushOrderSystemMessage(
        orderId,
        'Seller has marked the handover done. Buyer: check the account now. You have 30 minutes to confirm or report a problem.'
      );
      await createNotification({
        userId: order.buyerId,
        title: 'Handover Done — Check the Account Now',
        message: 'Check the account now. You have 30 minutes to confirm or report a problem.',
        type: 'alert',
        orderId,
      });
      await Promise.allSettled([
        sendBuyerHandoverDoneEmail({ ...order, id: orderId }),
        sendPushToUser(order.buyerId, {
          title: 'Handover Done — Check the Account Now',
          body: 'Check the account now. You have 30 minutes to confirm or report a problem.',
          url: `/orders/${orderId}`,
        }),
      ]);
      console.log(`Handover done for order ${orderId} (${listingTitle}); inspection window started.`);
    }

    const verificationStatus = verificationStatusAt(
      {
        verificationStartedAt: result.verificationStartedAt,
        verificationDeadline: result.verificationDeadline,
      },
      Date.now()
    );

    return res.json({
      success: true,
      alreadyDone: result.alreadyDone,
      verificationStartedAt: result.verificationStartedAt,
      verificationDeadline: result.verificationDeadline,
      verificationStatus,
    });
  } catch (err) {
    return errorResponse(res, err, 'Handover done error');
  }
}

/**
 * POST /api/escrow/handover/confirm — BUYER taps "Confirm, all good". Completes
 * the order immediately, releases escrow and queues the payout for admin
 * processing. Transactional so it can never race the auto-complete loop into
 * double-counting a sale.
 */
async function confirmHandover(req, res) {
  try {
    const { orderId } = req.body || {};
    const userId = req.user.uid;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.buyerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the buyer can confirm the handover' });
    }

    const status = canonicalStatus(order.status);
    if (status === 'completed') {
      return res.json({ success: true, status: 'completed', alreadyCompleted: true });
    }
    if (status === 'disputed') {
      return res.status(400).json({ success: false, error: 'This order has an open dispute. Wait for the admin review.' });
    }
    if (!canRelease(order.status)) {
      return res.status(400).json({ success: false, error: 'This order is not ready to confirm yet' });
    }
    if (!hasReachedStage(order, 'handover_done')) {
      return res.status(400).json({ success: false, error: 'The seller must tap Handover done before you can confirm.' });
    }
    assertValidTransition(order.status, 'completed');

    let completedOrder = null;
    let alreadyCompleted = false;

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) throw httpError(404, 'Order not found');
      const fresh = snap.data();
      if (fresh.buyerId !== userId) {
        throw httpError(403, 'Only the buyer can confirm the handover');
      }
      const freshStatus = canonicalStatus(fresh.status);
      if (freshStatus === 'completed') {
        completedOrder = fresh;
        alreadyCompleted = true;
        return;
      }
      if (freshStatus === 'disputed') {
        throw httpError(400, 'This order has an open dispute. Wait for the admin review.');
      }
      if (freshStatus !== 'credentials_submitted') {
        throw httpError(400, 'This order is not ready to confirm yet');
      }
      const freshDisputeStatus = (fresh.disputeStatus || '').toLowerCase();
      if (freshDisputeStatus === 'open' || freshDisputeStatus === 'under_review') {
        throw httpError(400, 'This order has an open dispute. Wait for the admin review.');
      }
      assertValidTransition(fresh.status, 'completed');

      const now = nowTimestamp();
      tx.update(orderRef, {
        status: 'completed',
        escrowStatus: 'released',
        payoutStatus: fresh.payoutStatus === 'paid' ? 'paid' : 'payout_pending_admin_manual',
        buyerConfirmedReceipt: true,
        buyerConfirmedAt: now,
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (fresh.listingId) {
        tx.update(adminDb.collection('listings').doc(fresh.listingId), {
          status: 'sold',
          reservedById: admin.firestore.FieldValue.delete(),
          reservedAt: admin.firestore.FieldValue.delete(),
          updatedAt: serverTimestamp(),
        });
      }

      if (fresh.sellerId) {
        tx.update(adminDb.collection('users').doc(fresh.sellerId), sellerCompletedSaleUpdate());
      }

      completedOrder = fresh;
    });

    if (alreadyCompleted) {
      return res.json({ success: true, status: 'completed', alreadyCompleted: true });
    }

    reconcileAsync();

    await pushOrderSystemMessage(
      orderId,
      'Buyer confirmed the handover is all good. Transaction complete. Escrow released and the payout is queued for admin processing.'
    );

    await createNotification({
      userId: order.sellerId,
      title: 'Payment Released',
      message: `The buyer confirmed the handover for "${order.listingTitle || 'your listing'}". Your ${formatAmount(order.amount)} payout is queued for admin processing.`,
      type: 'payment',
      orderId,
    });

    const emailOrder = { ...completedOrder, ...order, id: orderId };
    await Promise.allSettled([
      sendOrderCompletedEmail(emailOrder),
      sendAdminPayoutRequiredEmail(emailOrder),
    ]);

    const feePercent = await getPlatformFeePercent();
    await sendPushToUser(order.sellerId, {
      title: 'Payment Released',
      body: `KES ${sellerPayout(order.amount, feePercent).toLocaleString('en-KE')} will be sent to you shortly`,
      url: '/transfer-room',
    });

    return res.json({ success: true, status: 'completed' });
  } catch (err) {
    return errorResponse(res, err, 'Handover confirm error');
  }
}

async function dispute(req, res) {
  try {
    const body = req.body || {};
    const { orderId } = body;
    const userId = req.user.uid;

    const rawReason = String(body.reason || '').trim();
    let disputeReason = rawReason.toLowerCase();
    let disputeDetails = String(body.details ?? body.note ?? '').trim();
    const rawEvidence = body.screenshots ?? body.evidence ?? [];

    if (!orderId || !rawReason) {
      return res.status(400).json({ success: false, error: 'orderId and reason are required' });
    }
    // Older cached clients sent the free-text explanation as `reason` with no
    // dropdown key; keep them working by mapping it to "other".
    if (!isValidDisputeReason(disputeReason)) {
      if (!disputeDetails && rawReason.length >= 20) {
        disputeDetails = rawReason;
        disputeReason = 'other';
      } else {
        return res.status(400).json({ success: false, error: 'Select a valid reason for reporting the problem.' });
      }
    }
    if (Array.isArray(rawEvidence) && rawEvidence.length > MAX_DISPUTE_EVIDENCE) {
      return res.status(400).json({ success: false, error: `Up to ${MAX_DISPUTE_EVIDENCE} screenshots are allowed.` });
    }
    const evidence = sanitizeEvidenceUrls(rawEvidence);

    // The free-text note gives the admin the specifics; it must be meaningful.
    const message =
      disputeDetails || (disputeReason.length >= 20 ? disputeReason : '');
    if (message.length < 20) {
      return res
        .status(400)
        .json({ success: false, error: 'Please describe the issue in at least 20 characters.' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();

    if (order.buyerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the buyer can raise a dispute' });
    }

    if (order.status === 'disputed') {
      return res.status(400).json({ success: false, error: 'A dispute is already open for this order' });
    }

    if (!canDispute(order.status)) {
      return res.status(400).json({ success: false, error: 'Order cannot be disputed in its current state' });
    }

    // ENFORCE 30-minute inspection window for disputes. Once the window has
    // expired the order completes automatically and a dispute is closed.
    const verificationStatus = verificationStatusAt(order, Date.now());
    if (verificationStatus === 'expired') {
      return res.status(403).json({
        success: false,
        error: 'The 30-minute check window for this order has closed. Contact admin on WhatsApp if you have an urgent issue.',
        disputeWindowClosed: true,
      });
    }

    assertValidTransition(order.status, 'disputed');

    // First-class dispute state: never leaves escrow status contradictory,
    // and every field that surfaces on the admin dashboard is written atomically.
    await orderRef.update({
      status: 'disputed',
      paymentStatus: order.paymentStatus || 'paid',
      escrowStatus: 'held',
      disputeStatus: 'open',
      disputeReason,
      disputeDetails: message,
      disputeEvidence: evidence,
      disputedBy: userId,
      disputedAt: serverTimestamp(),
      disputeUpdatedAt: serverTimestamp(),
      disputeRaisedAt: serverTimestamp(),
      disputeRaisedBy: userId,
      sellerNotified: true,
      adminReviewRequired: true,
      updatedAt: serverTimestamp(),
    });

    // Dedicated dispute record so the Command Center can read disputes without
    // walking every order. The order document remains the source of truth.
    await adminDb.collection('disputes').doc(orderId).set(
      {
        orderId,
        buyerId: order.buyerId || null,
        sellerId: order.sellerId || null,
        listingId: order.listingId || null,
        listingTitle: order.listingTitle || '',
        buyerName: order.buyerDisplayName || '',
        sellerName: order.sellerDisplayName || '',
        amount: order.amount ?? null,
        disputeReason,
        disputeDetails: message,
        evidence,
        handoverStage: normalizeHandoverStage(order),
        handoverStages: order.handoverStages || null,
        disputeRaisedAt: serverTimestamp(),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => {
      // Never block the buyer's dispute on an auxiliary index record.
      console.error('Dispute record write error:', err);
    });

    const shortId = orderId.slice(0, 8).toUpperCase();
    const reasonLabel = disputeReasonLabel(disputeReason);

    await pushOrderSystemMessage(
      orderId,
      `Buyer has reported a problem on Order #${shortId}: ${reasonLabel}. Escrow is frozen while the admin reviews the case.`
    );

    await createNotification({
      userId: order.sellerId,
      title: 'DISPUTE RAISED',
      message: `A buyer has raised a dispute on Order #${shortId} for "${order.listingTitle || 'your listing'}". Reason: ${reasonLabel}. Reply on the order page with any evidence. Your payout is on hold while the dispute is reviewed.`,
      type: 'alert',
      orderId,
    });

    const adminId = await getAdminUserId();
    await createNotification({
      userId: adminId,
      title: 'New Dispute',
      message: `A buyer raised a dispute on Order #${shortId} for "${order.listingTitle || 'the listing'}". Reason: ${reasonLabel}. Open the Command Center to review the evidence.`,
      type: 'alert',
      orderId,
    });

    // Trusted event: dispute opened. Never blocks the workflow.
    await sendDisputeRaisedEmail({
      ...order,
      id: orderId,
      disputeReason: reasonLabel,
      disputeDetails: message,
      disputeEvidence: evidence,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Dispute submission error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * POST /api/escrow/dispute/reply — SELLER adds a reply with optional
 * screenshots while the order is disputed. Appends to `disputeReplies` on the
 * order and mirrors it onto the admin dispute record.
 */
async function replyToDispute(req, res) {
  try {
    const body = req.body || {};
    const { orderId } = body;
    const userId = req.user.uid;
    const message = String(body.message || '').trim();
    const rawEvidence = body.screenshots ?? body.evidence ?? [];

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }
    if (!message) {
      return res.status(400).json({ success: false, error: 'Write a reply for the admin before sending.' });
    }
    if (message.length > MAX_DISPUTE_REPLY_LENGTH) {
      return res.status(400).json({ success: false, error: `Replies must be ${MAX_DISPUTE_REPLY_LENGTH} characters or fewer.` });
    }
    if (Array.isArray(rawEvidence) && rawEvidence.length > MAX_DISPUTE_EVIDENCE) {
      return res.status(400).json({ success: false, error: `Up to ${MAX_DISPUTE_EVIDENCE} screenshots are allowed.` });
    }
    const evidence = sanitizeEvidenceUrls(rawEvidence);

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.sellerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the seller can reply to a dispute' });
    }
    if (order.status !== 'disputed') {
      return res.status(400).json({ success: false, error: 'A reply can only be added while the order is disputed.' });
    }

    const reply = {
      id: crypto.randomUUID(),
      message,
      evidence,
      by: userId,
      name: order.sellerDisplayName || 'Seller',
      at: nowTimestamp(),
    };

    await orderRef.update({
      disputeReplies: admin.firestore.FieldValue.arrayUnion(reply),
      disputeUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await adminDb.collection('disputes').doc(orderId).set(
      {
        sellerReplies: admin.firestore.FieldValue.arrayUnion(reply),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => console.error('Dispute reply mirror error:', err));

    const shortId = orderId.slice(0, 8).toUpperCase();
    await createNotification({
      userId: order.buyerId,
      title: 'Seller Replied to Your Dispute',
      message: `The seller replied on the dispute for "${order.listingTitle || 'your order'}" (Order #${shortId}). Open the order to read it and see any screenshots.`,
      type: 'alert',
      orderId,
    });

    const adminId = await getAdminUserId();
    await createNotification({
      userId: adminId,
      title: 'Seller Replied to Dispute',
      message: `The seller replied on Order #${shortId} for "${order.listingTitle || 'the listing'}" and may have added screenshots.`,
      type: 'alert',
      orderId,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Dispute reply error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * POST /api/escrow/credentials/reveal — LEGACY buyer window start for orders
 * created before the WhatsApp-first handover model. New orders start the
 * 30-minute window when the seller taps "Handover done"; for those orders this
 * endpoint is rejected and never starts or moves the window.
 *
 * SERVER-AUTHORITATIVE and IDEMPOTENT: first reveal wins; existing boundaries
 * are returned verbatim afterwards.
 */
async function revealCredentials(req, res) {
  try {
    const { orderId } = req.body;
    const userId = req.user.uid;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'orderId is required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();

    if (order.buyerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the assigned buyer can reveal account details' });
    }

    if (canonicalStatus(order.status) !== 'credentials_submitted') {
      return res.status(400).json({ success: false, error: 'Account details are not available yet — the seller must share the login first' });
    }

    // New handover orders: the window is owned by the seller's Handover done tap.
    if (order.handoverStage || order.handoverStages) {
      const existingStart = verificationStartMs(order);
      if (existingStart == null) {
        return res.status(409).json({
          success: false,
          error: 'The 30-minute check window starts when the seller taps Handover done.',
        });
      }
    }

    let reveal;
    const nowMs = Date.now();

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      const latest = snap.exists ? snap.data() : null;

      // Already started (current or legacy order): return the stored window.
      const existingStart = verificationStartMs(latest);
      if (existingStart != null) {
        reveal = {
          verificationStartedAt: existingStart,
          credentialsRevealedAt: existingStart,
          verificationDeadline:
            (latest.verificationDeadline && latest.verificationDeadline.toMillis
              ? latest.verificationDeadline.toMillis()
              : latest.verificationDeadline) ?? verificationDeadlineAfter(existingStart),
        };
        return;
      }

      const startedAt = nowMs;
      const deadline = verificationDeadlineAfter(startedAt);
      reveal = {
        verificationStartedAt: startedAt,
        credentialsRevealedAt: startedAt,
        verificationDeadline: deadline,
      };

      await tx.update(orderRef, {
        verificationStartedAt: admin.firestore.Timestamp.fromMillis(startedAt),
        credentialsRevealedAt: admin.firestore.Timestamp.fromMillis(startedAt),
        verificationDeadline: admin.firestore.Timestamp.fromMillis(deadline),
        updatedAt: serverTimestamp(),
      });
    });

    const status = verificationStatusAt(
      {
        verificationStartedAt: reveal.verificationStartedAt,
        verificationDeadline: reveal.verificationDeadline,
      },
      Date.now()
    );

    return res.json({
      success: true,
      verificationStartedAt: reveal.verificationStartedAt,
      credentialsRevealedAt: reveal.credentialsRevealedAt,
      verificationDeadline: reveal.verificationDeadline,
      verificationStatus: status,
    });
  } catch (err) {
    console.error('Credentials reveal error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * POST /api/escrow/delivery — OPTIONAL on-site credentials form ("Share the
 * login here instead of WhatsApp"). Stored in the private
 * orders/{orderId}/delivery subcollection (never in chat messages, URLs,
 * localStorage, or logs) and counts as the seller_shared_login stage.
 */
async function submitDelivery(req, res) {
  try {
    const { orderId, accountEmail, accountPassword } = req.body;
    const userId = req.user.uid;

    if (!orderId || !accountEmail || !accountPassword) {
      return res.status(400).json({ success: false, error: 'orderId, accountEmail and accountPassword are required' });
    }

    const accountEmailStr = String(accountEmail).trim();
    const accountPasswordStr = String(accountPassword);

    if (!accountEmailStr || !accountPasswordStr) {
      return res.status(400).json({ success: false, error: 'Account email and password are required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();

    if (order.sellerId !== userId) {
      return res.status(403).json({ success: false, error: 'Only the seller can share the login details' });
    }

    if (!canDeliver(order.status)) {
      return res.status(400).json({ success: false, error: 'This order cannot accept login details in its current state' });
    }

    assertValidTransition(order.status, 'credentials_submitted');

    const deliveryRef = orderRef.collection('delivery').doc();
    await deliveryRef.set({
      id: deliveryRef.id,
      accountEmail: accountEmailStr,
      accountPassword: accountPasswordStr,
      submittedById: userId,
      submittedByName: order.sellerDisplayName || 'Seller',
      createdAt: serverTimestamp(),
    });

    const now = nowTimestamp();
    const stageUpdate = buildHandoverStageUpdate(
      order,
      'seller_shared_login',
      sellerActor(order, userId),
      now
    );

    await orderRef.update({
      status: 'credentials_submitted',
      handoverStage: stageUpdate.handoverStage,
      handoverStages: stageUpdate.handoverStages,
      sellerSharedLoginAt: order.sellerSharedLoginAt || now,
      credentialsSubmittedAt: order.credentialsSubmittedAt || now,
      sellerSharedLoginVia: order.sellerSharedLoginVia || 'on_site_form',
      updatedAt: serverTimestamp(),
    });

    // The optional on-site form counts as seller_shared_login and notifies the
    // buyer exactly like the WhatsApp share-login tap.
    await notifyLoginShared(order, orderId);

    return res.json({ success: true });
  } catch (err) {
    console.error('Delivery submission error:', err);
    return res.status(500).json({ success: false, error: 'Failed to share the login details' });
  }
}

/**
 * POST /api/escrow/resolve — admin-only. Resolves a dispute (or completes a
 * manual admin release/refund for a paid order) FROM THE BACKEND so that the
 * resolution writes, chat message, notifications and emails all happen behind
 * the trusted event — the admin never mutates Firestore directly.
 *
 * The manual payment action itself (Paystack payout/reversal) stays with the
 * admin, exactly as today — this endpoint records the resolution.
 */
const canResolve = (status) =>
  ['awaiting_seller_delivery', 'credentials_submitted', 'disputed'].includes(canonicalStatus(status));

async function resolve(req, res) {
  try {
    const { orderId, resolution } = req.body;
    const adminNote = String(req.body.adminNote || '').trim().slice(0, 2000);
    const actor = req.user;

    if (!orderId || !resolution) {
      return res.status(400).json({ success: false, error: 'orderId and resolution are required' });
    }
    if (resolution !== 'release' && resolution !== 'refund') {
      return res.status(400).json({ success: false, error: 'resolution must be "release" or "refund"' });
    }
    if (!actor.email || actor.email !== ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Admin access required' });
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    const isDisputed = order.status === 'disputed';

    if (!canResolve(order.status)) {
      return res.status(400).json({ success: false, error: 'Order cannot be resolved in its current state' });
    }

    const isRelease = resolution === 'release';
    const resolutionKey = isRelease ? 'released_to_seller' : 'refunded';
    const orderStatus = isRelease ? 'completed' : 'refunded';
    const escrowStatus = isRelease ? 'released' : 'refunded';
    const resolvedAt = new Date().toISOString();

    // Documented admin-only arcs: awaiting_seller_delivery|credentials_submitted
    // -> completed/refunded, and disputed -> completed/refunded.
    assertValidTransition(order.status, orderStatus, { admin: true });

    const patch = {
      status: orderStatus,
      escrowStatus,
      updatedAt: serverTimestamp(),
    };
    if (orderStatus === 'completed') {
      patch.completedAt = serverTimestamp();
      patch.payoutStatus = order.payoutStatus === 'paid' ? 'paid' : 'payout_pending_admin_manual';
    }
    if (isDisputed) {
      Object.assign(patch, {
        disputeStatus: 'resolved',
        disputeResolution: resolutionKey,
        disputeResolvedAt: resolvedAt,
        disputeResolvedBy: actor.uid || '',
        disputeResolvedByName: actor.name || 'Admin',
        disputeUpdatedAt: resolvedAt,
        adminReviewRequired: false,
        resolvedAt,
        resolvedById: actor.uid || '',
        resolvedByName: actor.name || 'Admin',
      });
    }
    if (adminNote) patch.adminNote = adminNote;
    await orderRef.update(patch);

    // Keep the dedicated dispute record in step with the order.
    if (isDisputed) {
      await adminDb.collection('disputes').doc(orderId).set(
        {
          status: 'resolved',
          resolution: resolutionKey,
          resolvedAt,
          resolvedById: actor.uid || '',
          resolvedByName: actor.name || 'Admin',
          adminNote: adminNote || '',
          orderStatus,
          escrowStatus,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => console.error('Dispute record update error:', err));
    }

    // Audit trail: dispute rulings use the same action names as the Marketplace
    // Admin Control Centre so both dashboards show one resolution history.
    const auditAction = isDisputed
      ? isRelease
        ? 'dispute.ruledForSeller'
        : 'dispute.ruledForBuyer'
      : isRelease
        ? 'order.escrowReleased'
        : 'order.refunded';
    await logAction({
      actorUid: actor.uid || '',
      actorEmail: actor.email || '',
      actorRole: 'superAdmin',
      action: auditAction,
      targetType: 'order',
      targetId: orderId,
      targetDescription: `Order #${String(orderId).slice(0, 8).toUpperCase()}${
        order.listingTitle ? ` — ${order.listingTitle}` : ''
      }`,
      metadata: {
        amount: Number(order.amount) || 0,
        buyerId: order.buyerId || '',
        sellerId: order.sellerId || '',
        listingId: order.listingId || '',
        disputeReason: order.disputeReason || '',
        disputed: isDisputed,
        resolution: isRelease
          ? isDisputed
            ? 'seller_favored'
            : 'released_to_seller'
          : isDisputed
            ? 'buyer_favored'
            : 'refunded',
        resolutionKey,
        adminNote: adminNote || '',
      },
      ip: req.ip,
    });

    if (isRelease) {
      if (order.listingId) {
        await adminDb.collection('listings').doc(order.listingId).update({
          status: 'sold',
          reservedById: admin.firestore.FieldValue.delete(),
          reservedAt: admin.firestore.FieldValue.delete(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      if (order.sellerId) {
        await adminDb.collection('users').doc(order.sellerId)
          .update(sellerCompletedSaleUpdate())
          .catch(() => {});
      }
      reconcileAsync();
    } else {
      if (order.listingId) {
        await adminDb.collection('listings').doc(order.listingId).update({
          status: 'active',
          reservedById: admin.firestore.FieldValue.delete(),
          reservedAt: admin.firestore.FieldValue.delete(),
          soldAt: admin.firestore.FieldValue.delete(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        reconcileAsync(); // listing re-listed -> available counter refreshes
      }
    }

    const systemMessage = isDisputed
      ? (isRelease
          ? `Admin resolved the dispute in the seller's favour. Funds released to seller. A manual payout to the seller is pending admin confirmation.`
          : `Admin resolved the dispute in the buyer's favour. Order refunded. A manual refund to the buyer is pending admin confirmation.`)
      : (isRelease
          ? 'Escrow released by admin. Order completed — payout pending.'
          : 'Order refunded by admin. The listing has been re-listed.');

    await orderRef.collection('messages').add({
      senderId: 'system',
      senderDisplayName: 'System',
      senderRole: 'system',
      messageType: 'system',
      content: systemMessage,
      text: systemMessage,
      createdAt: serverTimestamp(),
    }).catch(() => {});

    if (isRelease) {
      await createNotification({
        userId: order.sellerId,
        title: isDisputed ? 'Payment Released' : 'Escrow Released',
        message: isDisputed
          ? `The dispute for "${order.listingTitle || 'your listing'}" was resolved in your favour. ${formatAmount(order.amount)} has been released to you. Complete the payout to your registered payout phone.`
          : `Escrow for "${order.listingTitle || 'your listing'}" (${formatAmount(order.amount)}) was released to you. Complete the payout to your registered payout phone.`,
        type: 'payment',
        orderId,
      });
      await createNotification({
        userId: order.buyerId,
        title: isDisputed ? 'Dispute Resolved' : 'Order Completed',
        message: isDisputed
          ? `Your dispute for "${order.listingTitle || ''}" was resolved in the seller's favour. The order is complete.`
          : `Your order "${order.listingTitle || ''}" was completed. Thank you for shopping with eHub Kenya.`,
        type: 'order',
        orderId,
      });
    } else {
      await createNotification({
        userId: order.buyerId,
        title: 'Refund Issued',
        message: `Your dispute for "${order.listingTitle || 'your order'}" was resolved in your favour. ${formatAmount(order.amount)} will be refunded back to your payment method.`,
        type: 'payment',
        orderId,
      });
      await createNotification({
        userId: order.sellerId,
        title: 'Order Refunded',
        message: `The order "${order.listingTitle || ''}" was refunded to the buyer. Your listing is now live again.`,
        type: 'order',
        orderId,
      });
    }

    const emailOrder = { ...order, id: orderId };
    if (isDisputed) {
      await sendDisputeResolvedEmail(emailOrder, { toRole: 'seller', resolution });
      await sendDisputeResolvedEmail(emailOrder, { toRole: 'buyer', resolution });
    } else if (isRelease) {
      await sendOrderCompletedEmail(emailOrder);
    } else {
      await sendOrderRefundedEmail(emailOrder);
    }

    return res.json({ success: true, resolutionKey });
  } catch (err) {
    console.error('Escrow resolve error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function releaseMaturedOrders(req, res) {
  try {
    const { runMaturedReleasePass } = require('../services/escrowAutoRelease');

    if (!req.user || req.user.email !== ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Admin only' });
    }

    const result = await runMaturedReleasePass({ limit: 100 });
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('Matured release pass error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

function formatAmount(amount) {
  return `KES ${Number(amount || 0).toLocaleString('en-KE')}`;
}

module.exports = {
  release,
  dispute,
  replyToDispute,
  submitDelivery,
  resolve,
  revealCredentials,
  shareLogin,
  markBuyerLoggedIn,
  markBuyerChangedCredentials,
  handoverDone,
  confirmHandover,
  releaseMatured: releaseMaturedOrders,
  releaseMaturedOrders,
};
