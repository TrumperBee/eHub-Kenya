// Pure validation, record-shaping and rate-limit helpers for admin -> user
// support messages. No Firebase imports so node --test can cover every rule
// without credentials or network access.

const MAX_MESSAGE_LENGTH = 500;
const FROM_NAME = 'eHub Market Support';
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const ALLOWED_ROLES = new Set(['buyer', 'seller']);

function normalizeBody(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

function validateBody(value) {
  const body = normalizeBody(value);
  if (!body) return { ok: false, error: 'Message is required.' };
  if (body.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, body };
}

function normalizeRecipientRole(value) {
  if (typeof value !== 'string') return '';
  const role = value.trim().toLowerCase();
  return ALLOWED_ROLES.has(role) ? role : '';
}

/**
 * Resolve and validate whether the recipient is the buyer or seller. When an
 * order is referenced the recipient must be one of its two parties, and an
 * explicitly supplied role must match that party.
 */
function resolveRecipientRole({ order = null, toUid = '', requestedRole = '' } = {}) {
  const rawRequested = typeof requestedRole === 'string' ? requestedRole.trim() : '';
  const requested = normalizeRecipientRole(rawRequested);
  if (rawRequested && !requested) {
    return { ok: false, error: 'Recipient role must be buyer or seller.' };
  }

  if (!order) {
    return { ok: true, role: requested || 'buyer' };
  }

  const isBuyer = Boolean(toUid) && order.buyerId === toUid;
  const isSeller = Boolean(toUid) && order.sellerId === toUid;
  if (!isBuyer && !isSeller) {
    return { ok: false, error: 'Order does not belong to this recipient.' };
  }
  if (requested === 'buyer' && !isBuyer) {
    return { ok: false, error: 'Recipient is not the buyer on this order.' };
  }
  if (requested === 'seller' && !isSeller) {
    return { ok: false, error: 'Recipient is not the seller on this order.' };
  }

  return { ok: true, role: requested || (isBuyer ? 'buyer' : 'seller') };
}

function normalizeOrderId(value) {
  if (value == null || value === '') return { ok: true, orderId: '' };
  if (typeof value !== 'string') {
    return { ok: false, error: 'Invalid order reference.' };
  }
  const orderId = value.trim();
  if (!orderId) return { ok: true, orderId: '' };
  if (orderId.length > 128 || !/^[A-Za-z0-9_-]+$/.test(orderId)) {
    return { ok: false, error: 'Invalid order reference.' };
  }
  return { ok: true, orderId };
}

function normalizeUid(value) {
  if (typeof value !== 'string') return '';
  const uid = value.trim();
  if (!uid || uid.length > 128 || !/^[A-Za-z0-9_-]+$/.test(uid)) return '';
  return uid;
}

function shortOrderId(orderId) {
  return String(orderId || '').slice(0, 8).toUpperCase();
}

function shortPreview(value, max = 180) {
  const text = String(value || '');
  const limit = Number.isFinite(Number(max)) && Number(max) > 3 ? Number(max) : 180;
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 3).trimEnd()}...`;
}

/**
 * Fixed one-hour window per admin. Returns the next state without mutating
 * anything so the Firestore transaction can persist it atomically.
 */
function evaluateRateLimit({
  windowStartMs = null,
  count = 0,
  nowMs = Date.now(),
  limit = RATE_LIMIT_MAX,
  windowMs = RATE_LIMIT_WINDOW_MS,
} = {}) {
  const max = Number.isFinite(Number(limit))
    ? Math.max(0, Math.floor(Number(limit)))
    : RATE_LIMIT_MAX;
  const winMs = Number.isFinite(Number(windowMs))
    ? Math.max(1, Number(windowMs))
    : RATE_LIMIT_WINDOW_MS;
  const start = Number.isFinite(Number(windowStartMs)) ? Number(windowStartMs) : null;
  const current = Number.isFinite(Number(count))
    ? Math.max(0, Math.floor(Number(count)))
    : 0;
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();

  if (start == null || now < start || now - start >= winMs) {
    const allowed = max > 0;
    return {
      allowed,
      count: allowed ? 1 : 0,
      windowStartMs: allowed ? now : start,
      retryAfterMs: allowed ? 0 : winMs,
      remaining: allowed ? Math.max(0, max - 1) : 0,
    };
  }

  if (current >= max) {
    return {
      allowed: false,
      count: current,
      windowStartMs: start,
      retryAfterMs: Math.max(0, start + winMs - now),
      remaining: 0,
    };
  }

  const nextCount = current + 1;
  return {
    allowed: true,
    count: nextCount,
    windowStartMs: start,
    retryAfterMs: 0,
    remaining: Math.max(0, max - nextCount),
  };
}

function buildAdminMessageRecord({
  toUid,
  fromRole,
  body,
  orderId = '',
  orderShortId: shortId = '',
  recipientRole = 'buyer',
  senderUid = '',
  recipientName = '',
  orderTitle = '',
} = {}) {
  return {
    toUid,
    fromRole,
    fromName: FROM_NAME,
    orderId: orderId || null,
    body,
    readAt: null,
    senderUid: senderUid || '',
    recipientRole,
    recipientName: recipientName || '',
    orderShortId: shortId || '',
    orderTitle: orderTitle || '',
  };
}

function buildSupportNotification({
  messageId = '',
  toUid,
  orderId = '',
  body = '',
  orderShortId: shortId = '',
} = {}) {
  return {
    userId: toUid,
    title: `New message from ${FROM_NAME}`,
    message: shortPreview(body, 180),
    type: 'support',
    orderId: orderId || null,
    orderShortId: shortId || '',
    link: orderId ? `/orders/${orderId}` : '/inbox',
    read: false,
    adminMessageId: messageId || '',
  };
}

module.exports = {
  MAX_MESSAGE_LENGTH,
  FROM_NAME,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  normalizeBody,
  validateBody,
  normalizeRecipientRole,
  resolveRecipientRole,
  normalizeOrderId,
  normalizeUid,
  shortOrderId,
  shortPreview,
  evaluateRateLimit,
  buildAdminMessageRecord,
  buildSupportNotification,
};
