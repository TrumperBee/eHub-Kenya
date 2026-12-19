// eHub Kenya — overdue seller login-sharing policy (pure).
//
// Firestore-free, auth-free, clock-free: every rule here takes an order-like
// object plus the current time and returns a decision. The sweep service does
// the I/O, so the policy can be unit-tested without Firebase credentials.
//
// Timeline for a paid order where the seller has not shared the login yet
// (`seller_shared_login` stage not reached):
//   paidAt + 1h   -> first handover reminder (push + in-app to seller), once
//   paidAt + 5h   -> overdue reminder (push + in-app + email), never repeated
//   paidAt + 24h  -> escalate: increment the seller's `warnings`, show the red
//                    banner on the order, and auto-suspend at MAX_WARNINGS
//
// The clock stops as soon as the seller taps "I have shared the login details"
// or submits the optional on-site login form (`seller_shared_login` stage).
//
// `paidAt` is the authoritative clock. Legacy orders without it fall back to
// `createdAt`, which can only make the warning earlier than the true payment —
// never later.

const { hasReachedStage } = require('../services/handoverStages');

const HOUR = 60 * 60 * 1000;

const LOGIN_REMINDER_AFTER_MS = 1 * HOUR;
const REMINDER_AFTER_MS = 5 * HOUR;
const FLAG_AFTER_MS = 24 * HOUR;
const MAX_WARNINGS = 3;

function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

/** When the 5h/24h clocks start: paidAt, else createdAt. */
function overdueClockMs(order) {
  return toMillis(order?.paidAt) ?? toMillis(order?.createdAt);
}

/** Milliseconds the seller has had the paid order, or null when unknown. */
function overdueAgeMs(order, nowMs) {
  const start = overdueClockMs(order);
  if (start == null || !Number.isFinite(nowMs)) return null;
  return nowMs - start;
}

/**
 * What the sweep should do for this order right now.
 *
 * @returns {'none'|'reminder'|'flag'}
 *   none      — not overdue, already handled, or no longer awaiting delivery
 *   reminder  — between 5h and 24h and the reminder has not been sent
 *   flag      — 24h+ and the seller has not been flagged for this order
 */
function overdueStage(order, nowMs) {
  if (!order) return 'none';
  if (order.status !== 'awaiting_seller_delivery') return 'none';

  // The clock stops the moment the seller shares the login (WhatsApp tap or
  // optional on-site form). Legacy orders infer the stage from old fields.
  if (hasReachedStage(order, 'seller_shared_login')) return 'none';

  // The 24h escalation is recorded on the order as an idempotency guard.
  if (order.sellerOverdueFlaggedAt) return 'none';

  const age = overdueAgeMs(order, nowMs);
  if (age == null) return 'none';

  if (age >= FLAG_AFTER_MS) return 'flag';
  if (age >= REMINDER_AFTER_MS) {
    return order.sellerOverdueReminderSentAt ? 'none' : 'reminder';
  }
  return 'none';
}

/**
 * 1-hour handover reminder: the seller has had the paid order for an hour and
 * still has not tapped "I have shared the login details". Once-only, tracked by
 * `sellerHandoverReminderSentAt`. Skipped when the 5h/24h reminder already went
 * out so the seller is never sent two reminders in the same pass.
 */
function loginReminderDue(order, nowMs) {
  if (!order) return false;
  if (order.status !== 'awaiting_seller_delivery') return false;
  if (hasReachedStage(order, 'seller_shared_login')) return false;
  if (order.sellerHandoverReminderSentAt) return false;
  if (order.sellerOverdueReminderSentAt || order.sellerOverdueFlaggedAt) return false;
  // At 5h+ the 5h reminder / 24h flag takes over, so this 1h reminder must not
  // also fire in the same pass.
  if (overdueStage(order, nowMs) !== 'none') return false;

  const age = overdueAgeMs(order, nowMs);
  if (age == null) return false;
  return age >= LOGIN_REMINDER_AFTER_MS;
}

/**
 * Seller state after one flag. A suspended seller is never suspended twice and
 * the warning counter stops at the threshold so the UI cannot show 4/3 or 47.
 *
 * @param {{ warnings?: number|string, suspended?: boolean }} userData
 * @returns {{ warningCount: number, suspended: boolean, newlySuspended: boolean }}
 */
function nextSellerState(userData = {}, { maxWarnings = MAX_WARNINGS } = {}) {
  const parsed = Math.floor(Number(userData?.warnings));
  const previous = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const alreadySuspended = userData?.suspended === true;
  const warningCount = Math.min(previous + 1, maxWarnings);
  const suspended = alreadySuspended || warningCount >= maxWarnings;

  return {
    warningCount,
    suspended,
    newlySuspended: suspended && !alreadySuspended,
  };
}

module.exports = {
  LOGIN_REMINDER_AFTER_MS,
  REMINDER_AFTER_MS,
  FLAG_AFTER_MS,
  MAX_WARNINGS,
  toMillis,
  overdueClockMs,
  overdueAgeMs,
  overdueStage,
  loginReminderDue,
  nextSellerState,
};
