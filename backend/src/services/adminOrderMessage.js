// Admin -> buyer/seller message on a sold order.
//
// Firestore rules only allow the buyer, the seller or the super admin email
// (isAdmin()) to write to orders/{orderId}/messages. Marketplace admins are
// authenticated by custom claim and cannot write the chat from the browser, so
// both dashboards go through this backend helper: it writes the message as
// eHub Market Support, notifies the recipient in-app and sends a web push.

const { admin, adminDb } = require('./firebaseAdmin');
const { sendPushToUser } = require('./pushService');
const { canonicalStatus } = require('./orderStateMachine');
const { isSoldAccountOrder } = require('./soldAccountHelpers');

const MAX_MESSAGE_LENGTH = 1000;
const SENDER_DISPLAY_NAME = 'eHub Market Support';
// Same legacy status aliases the shared orders endpoint normalises.
const LEGACY_STATUS_ALIASES = {
  pending: 'pending_payment',
  payment_pending: 'pending_payment',
  awaiting: 'awaiting_seller_delivery',
  verifying: 'awaiting_seller_delivery',
  payment_confirmed: 'awaiting_seller_delivery',
  in_transfer: 'credentials_submitted',
  awaiting_admin: 'disputed',
};

const PARTY_LABELS = { buyer: 'buyer', seller: 'seller' };

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function cleanMessage(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function shortPreview(value, max = 180) {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 3).trimEnd()}...`;
}

async function sendPartyMessageFromAdmin({ orderId, message, actor = {}, party = 'buyer' } = {}) {
  const role = PARTY_LABELS[party] ? party : 'buyer';
  const roleLabel = PARTY_LABELS[role];
  if (!orderId) throw httpError(400, 'orderId is required');
  const clean = cleanMessage(message);
  if (!clean) throw httpError(400, 'Message is required');

  const orderRef = adminDb.collection('orders').doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) throw httpError(404, 'Order not found');

  const order = orderSnap.data() || {};
  const recipientId = order[`${role}Id`];
  if (!recipientId) throw httpError(400, `Order has no ${roleLabel} to message`);

  const rawStatus = String(order.status || '');
  const orderStatus = canonicalStatus(LEGACY_STATUS_ALIASES[rawStatus] || rawStatus);
  if (!isSoldAccountOrder(order, orderStatus)) {
    throw httpError(400, `${roleLabel[0].toUpperCase()}${roleLabel.slice(1)} messaging is only available for paid orders`);
  }

  const createdAt = admin.firestore.FieldValue.serverTimestamp();
  const msgRef = await orderRef.collection('messages').add({
    senderId: actor.uid || 'admin',
    senderDisplayName: SENDER_DISPLAY_NAME,
    senderRole: 'admin',
    messageType: 'text',
    content: clean,
    text: clean,
    createdAt,
  });

  // Best effort: the chat message is already saved, so notification/push
  // failures must not make the admin action look failed.
  try {
    const payload = {
      userId: recipientId,
      title: `Message from ${SENDER_DISPLAY_NAME}`,
      message: shortPreview(clean),
      type: 'order',
      orderId,
      link: `/orders/${orderId}`,
      read: false,
      createdAt,
    };
    await Promise.allSettled([
      adminDb.collection('notifications').add(payload),
      adminDb.collection('users').doc(recipientId).collection('notifications').add({
        title: payload.title,
        message: payload.message,
        type: payload.type,
        orderId,
        link: payload.link,
        read: false,
        createdAt,
      }),
    ]);
  } catch (err) {
    console.error(`${roleLabel} message notification failed for order ${orderId}:`, err.message);
  }

  try {
    await sendPushToUser(recipientId, {
      title: `Message from ${SENDER_DISPLAY_NAME}`,
      body: shortPreview(clean, 120),
      url: `/orders/${orderId}`,
    });
  } catch (err) {
    console.error(`${roleLabel} message push failed for order ${orderId}:`, err.message);
  }

  return {
    success: true,
    orderId,
    messageId: msgRef.id,
    [`${role}Id`]: recipientId,
    recipientRole: role,
    senderDisplayName: SENDER_DISPLAY_NAME,
    message: clean,
    createdAt: new Date().toISOString(),
  };
}

async function sendBuyerMessageFromAdmin(args = {}) {
  return sendPartyMessageFromAdmin({ ...args, party: 'buyer' });
}

async function sendSellerMessageFromAdmin(args = {}) {
  return sendPartyMessageFromAdmin({ ...args, party: 'seller' });
}

module.exports = {
  sendPartyMessageFromAdmin,
  sendBuyerMessageFromAdmin,
  sendSellerMessageFromAdmin,
  cleanMessage,
  MAX_MESSAGE_LENGTH,
  SENDER_DISPLAY_NAME,
};
