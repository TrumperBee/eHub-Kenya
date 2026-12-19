// eHub Kenya — shared handover progress view (pure).
//
// Firestore-free and clock-free so the admin dashboards, the reminder sweeps
// and the unit tests all agree on:
//   • the 5 handover stages and when each was completed,
//   • the time since payment,
//   • orange after 1 hour without "Seller Shared Login",
//   • red after 5 hours without "Seller Shared Login",
//   • which orders are in "Handover Done" with an open 30-minute window.

const {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  toMillis,
  normalizeHandoverStage,
  hasReachedStage,
  stageTimestampMs,
} = require('./handoverStages');
const {
  VERIFICATION_WINDOW_MS,
  verificationStartMs,
  verificationDeadlineMs,
  verificationStatusAt,
} = require('./verificationWindow');

const HOUR = 60 * 60 * 1000;
const HANDOVER_LOGIN_ALERT_MS = 1 * HOUR;
const HANDOVER_LOGIN_OVERDUE_MS = 5 * HOUR;
const BUYER_WINDOW_REMINDER_AFTER_MS = 10 * 60 * 1000;

const OPTIONAL_STAGES = new Set(['buyer_logged_in', 'buyer_changed_credentials']);
const TERMINAL_STATUSES = new Set([
  'refunded',
  'payment_failed',
  'cancelled',
  'expired',
  'pending_payment',
]);

function rawStatus(order = {}) {
  return String(order.status || '').toLowerCase();
}

function isDisputedOrder(order = {}) {
  const disputeStatus = String(order.disputeStatus || '').toLowerCase();
  return (
    rawStatus(order) === 'disputed' ||
    disputeStatus === 'open' ||
    disputeStatus === 'under_review'
  );
}

/** True while the order is paid and still in the handover lifecycle. */
function isHandoverActiveOrder(order = {}) {
  if (!order || TERMINAL_STATUSES.has(rawStatus(order))) return false;
  return hasReachedStage(order, 'payment_confirmed');
}

/** Payment time, with legacy fallbacks so old orders still show elapsed time. */
function handoverPaidMs(order = {}) {
  return (
    toMillis(order.paidAt) ??
    toMillis(order.createdAt) ??
    toMillis(order.soldAt) ??
    null
  );
}

/**
 * Full handover progress snapshot for one order.
 *
 * @param {object} order
 * @param {number} nowMs
 */
function handoverProgress(order = {}, nowMs = Date.now()) {
  const safe = order && typeof order === 'object' ? order : {};
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const stage = normalizeHandoverStage(safe);
  const map =
    safe.handoverStages && typeof safe.handoverStages === 'object'
      ? safe.handoverStages
      : {};

  const stages = HANDOVER_STAGES.map((name) => {
    const entry = map[name] && typeof map[name] === 'object' ? map[name] : {};
    const atMs = stageTimestampMs(safe, name);
    return {
      stage: name,
      label: HANDOVER_STAGE_LABELS[name] || name,
      atMs,
      reached: atMs != null,
      optional: OPTIONAL_STAGES.has(name),
      by: typeof entry.by === 'string' ? entry.by : '',
      role: typeof entry.role === 'string' ? entry.role : '',
      name: typeof entry.name === 'string' ? entry.name : '',
    };
  });

  const paidAtMs = handoverPaidMs(safe);
  const elapsedMs =
    paidAtMs != null && Number.isFinite(paidAtMs)
      ? Math.max(0, now - paidAtMs)
      : null;
  const hoursSincePayment =
    elapsedMs != null ? Math.round((elapsedMs / HOUR) * 10) / 10 : null;

  const active = isHandoverActiveOrder(safe);
  const awaitingLoginShare =
    active && !hasReachedStage(safe, 'seller_shared_login');

  let urgency = 'none';
  if (awaitingLoginShare && elapsedMs != null) {
    if (elapsedMs >= HANDOVER_LOGIN_OVERDUE_MS) urgency = 'red';
    else if (elapsedMs >= HANDOVER_LOGIN_ALERT_MS) urgency = 'orange';
  }

  const startedAtMs = verificationStartMs(safe);
  const deadlineMs = verificationDeadlineMs(safe);
  const verificationStatus = verificationStatusAt(safe, now);
  const remainingMs =
    deadlineMs != null ? Math.max(0, deadlineMs - now) : 0;
  const needsAttention =
    verificationStatus === 'active' &&
    !isDisputedOrder(safe) &&
    rawStatus(safe) !== 'completed';

  return {
    stage,
    stageIndex: HANDOVER_STAGES.indexOf(stage),
    stages,
    paidAtMs,
    elapsedMs,
    hoursSincePayment,
    awaitingLoginShare,
    urgency,
    needsAttention,
    verificationStartedAtMs: startedAtMs,
    verificationDeadlineMs: deadlineMs,
    verificationRemainingMs: remainingMs,
    verificationStatus,
  };
}

/**
 * Buyer reminder 10 minutes into the 30-minute check window when the buyer has
 * not confirmed or opened a dispute yet. `buyerWindowReminderSentAt` on the
 * order is the idempotency guard (claimed inside a transaction).
 */
function buyerWindowReminderDue(order = {}, nowMs = Date.now()) {
  if (!order || order.buyerWindowReminderSentAt) return false;
  if (order.buyerConfirmedAt || order.buyerConfirmedReceipt === true) return false;
  if (isDisputedOrder(order)) return false;
  if (verificationStatusAt(order, nowMs) !== 'active') return false;
  const startedAtMs = verificationStartMs(order);
  if (startedAtMs == null) return false;
  return nowMs - startedAtMs >= BUYER_WINDOW_REMINDER_AFTER_MS;
}

module.exports = {
  HANDOVER_LOGIN_ALERT_MS,
  HANDOVER_LOGIN_OVERDUE_MS,
  BUYER_WINDOW_REMINDER_AFTER_MS,
  VERIFICATION_WINDOW_MS,
  isDisputedOrder,
  isHandoverActiveOrder,
  handoverPaidMs,
  handoverProgress,
  buyerWindowReminderDue,
};
