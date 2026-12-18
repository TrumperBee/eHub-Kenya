// Pure helpers for Sold Accounts presentation. Kept free of Firebase so the
// stage, filter, search, warning and count rules can be unit tested and stay
// identical for both admin dashboards.

const SOLD_ACCOUNT_FILTERS = ['all', 'waiting_delivery', 'verifying', 'completed', 'disputed'];

const SOLD_ACCOUNT_ORDER_STAGES = new Set([
  'awaiting_seller_delivery',
  'credentials_submitted',
  'completed',
  'disputed',
]);

// Statuses that are never a sale, even if a stale paymentStatus/paidAt exists.
const NON_SALE_ORDER_STATUSES = new Set([
  'refunded',
  'payment_failed',
  'cancelled',
  'expired',
]);

const FILTER_ALIASES = {
  '': 'all',
  all: 'all',
  waiting: 'waiting_delivery',
  waiting_for_delivery: 'waiting_delivery',
  waiting_delivery: 'waiting_delivery',
  awaiting_seller_delivery: 'waiting_delivery',
  awaiting_delivery: 'waiting_delivery',
  verifying: 'verifying',
  credentials_submitted: 'verifying',
  verification: 'verifying',
  completed: 'completed',
  complete: 'completed',
  disputed: 'disputed',
  dispute: 'disputed',
};

const STAGE_LABELS = {
  waiting_delivery: 'Login Not Shared Yet',
  credentials_submitted: 'Login Shared',
  verifying: 'Buyer Checking Account',
  completed: 'Completed',
  disputed: 'Disputed',
};

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function normalizeSoldAccountFilter(value) {
  const key = String(value ?? '').trim().toLowerCase();
  return FILTER_ALIASES[key] || 'all';
}

/**
 * Where the sale currently sits. `orderStatus` is the canonical order status.
 */
function deriveSoldAccountStage(orderStatus, raw = {}) {
  if (orderStatus === 'disputed') return 'disputed';
  if (orderStatus === 'completed') return 'completed';
  if (orderStatus === 'credentials_submitted') {
    const handoverStage = raw.handoverStage || '';
    const doneStage =
      handoverStage === 'handover_done' ||
      (raw.handoverStages && raw.handoverStages.handover_done && raw.handoverStages.handover_done.at);
    const verifying = Boolean(
      doneStage || raw.verificationStartedAt || raw.credentialsRevealedAt
    );
    return verifying ? 'verifying' : 'credentials_submitted';
  }
  if (orderStatus === 'awaiting_seller_delivery') return 'waiting_delivery';
  if (!orderStatus) return 'completed';
  return 'waiting_delivery';
}

/**
 * Whether a stored order counts as a sold-account sale. Canonical paid
 * lifecycle stages qualify; a legacy/partial document that only carries
 * paymentStatus='paid' or paidAt also qualifies unless it was refunded or
 * otherwise closed. Refunded orders are always excluded (sale reversed).
 */
function isSoldAccountOrder(order = {}, orderStatus = '') {
  if (SOLD_ACCOUNT_ORDER_STAGES.has(orderStatus)) return true;
  if (NON_SALE_ORDER_STATUSES.has(orderStatus)) return false;
  return order?.paymentStatus === 'paid' || Boolean(order?.paidAt);
}

/**
 * Whether the seller has shared the login details. Credential values are never
 * part of Sold Accounts; this is a yes/no indicator only.
 */
function isCredentialsSubmitted(orderStatus, raw = {}) {
  if (orderStatus === 'credentials_submitted' || orderStatus === 'completed') return true;
  if (orderStatus === 'disputed') {
    return Boolean(
      raw.credentialsSubmittedAt ||
        raw.sellerSharedLoginAt ||
        raw.verificationStartedAt ||
        raw.credentialsRevealedAt ||
        raw.delivery
    );
  }
  return false;
}

/**
 * Hours since payment + warning colour while the login is still not shared:
 *   ''       -> under 5 hours (or login already shared)
 *   'orange' -> over 5 hours without the login
 *   'red'    -> over 24 hours without the login
 */
function soldAccountWaitInfo({ paidAtMs = 0, nowMs = Date.now(), waitingForCredentials = false } = {}) {
  if (!paidAtMs || !Number.isFinite(paidAtMs)) {
    return { hoursSincePayment: null, warning: '' };
  }
  const elapsedMs = Math.max(0, nowMs - paidAtMs);
  const hoursSincePayment = Math.round((elapsedMs / 3600000) * 10) / 10;
  let warning = '';
  if (waitingForCredentials) {
    if (elapsedMs > TWENTY_FOUR_HOURS_MS) warning = 'red';
    else if (elapsedMs > FIVE_HOURS_MS) warning = 'orange';
  }
  return { hoursSincePayment, warning };
}

function soldAccountStageMatchesFilter(stage, filter) {
  const normalized = normalizeSoldAccountFilter(filter);
  if (normalized === 'all') return true;
  if (normalized === 'waiting_delivery') return stage === 'waiting_delivery';
  if (normalized === 'verifying') {
    return stage === 'credentials_submitted' || stage === 'verifying';
  }
  return stage === normalized;
}

function accountMatchesFilter(account = {}, filter) {
  return soldAccountStageMatchesFilter(account.stage, filter);
}

function accountMatchesSearch(account = {}, search) {
  const needle = String(search ?? '').trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    account.title,
    account.buyerUsername,
    account.buyerName,
    account.sellerUsername,
    account.sellerName,
    account.orderId,
    account.shortId,
    account.listingId,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function buildSoldAccountCounts(accounts = []) {
  const counts = {
    all: 0,
    waiting_delivery: 0,
    verifying: 0,
    completed: 0,
    disputed: 0,
  };
  accounts.forEach((account) => {
    counts.all += 1;
    const stage = account?.stage || 'completed';
    if (stage === 'waiting_delivery') counts.waiting_delivery += 1;
    else if (stage === 'credentials_submitted' || stage === 'verifying') counts.verifying += 1;
    else if (stage === 'disputed') counts.disputed += 1;
    else counts.completed += 1;
  });
  return counts;
}

module.exports = {
  SOLD_ACCOUNT_FILTERS,
  SOLD_ACCOUNT_ORDER_STAGES,
  STAGE_LABELS,
  FIVE_HOURS_MS,
  TWENTY_FOUR_HOURS_MS,
  normalizeSoldAccountFilter,
  isSoldAccountOrder,
  deriveSoldAccountStage,
  isCredentialsSubmitted,
  soldAccountWaitInfo,
  soldAccountStageMatchesFilter,
  accountMatchesFilter,
  accountMatchesSearch,
  buildSoldAccountCounts,
};
