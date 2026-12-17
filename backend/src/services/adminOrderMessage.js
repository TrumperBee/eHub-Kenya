// Admin -> buyer message on a sold order.
//
// Firestore rules only allow the buyer, the seller or the super admin email
// (isAdmin()) to write to orders/{orderId}/messages. Marketplace admins are
// authenticated by custom claim and cannot write the chat from the browser, so
// both dashboards go through this backend helper: it writes the message as
// eHub Market Support, notifies the buyer in-app and sends a web push. The
// seller messaging action is a later phase.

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

async function sendBuyerMessageFromAdmin({ orderId, message, actor = {} } = {}) {
  if (!orderId) throw httpError(400, 'orderId is required');
  const clean = cleanMessage(message);
  if (!clean) throw httpError(400, 'Message is required');

  const orderRef = adminDb.collection('orders').doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) throw httpError(404, 'Order not found');

  const order = orderSnap.data() || {};
  if (!order.buyerId) throw httpError(400, 'Order has no buyer to message');

  const rawStatus = String(order.status || '');
  const orderStatus = canonicalStatus(LEGACY_STATUS_ALIASES[rawStatus] || rawStatus);
  if (!isSoldAccountOrder(order, orderStatus)) {
    throw httpError(400, 'Buyer messaging is only available for paid orders');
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
    await adminDb.collection('notifications').add({
      userId: order.buyerId,
      title: `Message from ${SENDER_DISPLAY_NAME}`,
      message: shortPreview(clean),
      type: 'order',
      orderId,
      link: `/orders/${orderId}`,
      read: false,
      createdAt,
    });
  } catch (err) {
    console.error(`Buyer message notification failed for order ${orderId}:`, err.message);
  }

  try {
    await sendPushToUser(order.buyerId, {
      title: `Message from ${SENDER_DISPLAY_NAME}`,
      body: shortPreview(clean, 120),
      url: `/orders/${orderId}`,
    });
  } catch (err) {
    console.error(`Buyer message push failed for order ${orderId}:`, err.message);
  }

  return {
    success: true,
    orderId,
    messageId: msgRef.id,
    buyerId: order.buyerId,
    senderDisplayName: SENDER_DISPLAY_NAME,
    message: clean,
    createdAt: new Date().toISOString(),
  };
}

module.exports = {
  sendBuyerMessageFromAdmin,
  cleanMessage,
  MAX_MESSAGE_LENGTH,
  SENDER_DISPLAY_NAME,
};
