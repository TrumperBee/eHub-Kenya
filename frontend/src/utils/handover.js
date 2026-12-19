// Pure handover-stage helpers shared by buyer/seller/admin order views.
// Mirrors backend/src/services/handoverStages.js so both sides agree on stage
// order, labels, account link types and dispute reasons.

export const HANDOVER_STAGES = [
  'payment_confirmed',
  'seller_shared_login',
  'buyer_logged_in',
  'buyer_changed_credentials',
  'handover_done',
];

export const HANDOVER_STAGE_LABELS = {
  payment_confirmed: 'Payment Confirmed',
  seller_shared_login: 'Seller Shared Login',
  buyer_logged_in: 'Buyer Logged In',
  buyer_changed_credentials: 'Buyer Changed Credentials',
  handover_done: 'Handover Done',
};

export const HANDOVER_STAGE_HINTS = {
  payment_confirmed: 'Payment confirmed and held in escrow.',
  seller_shared_login: 'Seller taps "I have shared the login details" after sending the login on WhatsApp or with the login form.',
  buyer_logged_in: 'Optional: buyer taps "I can log in".',
  buyer_changed_credentials: 'Optional: buyer taps "I changed the email and password".',
  handover_done: 'Seller taps "Handover done". The buyer then has 30 minutes to confirm or report a problem.',
};

export const ACCOUNT_LINK_TYPES = [
  { value: 'konami_id', label: 'Konami ID only' },
  { value: 'google_play', label: 'Google Play' },
  { value: 'apple', label: 'Apple' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'other', label: 'Other' },
];

export const ACCOUNT_LINK_TYPE_LABELS = ACCOUNT_LINK_TYPES.reduce((acc, item) => {
  acc[item.value] = item.label;
  return acc;
}, {});

const ACCOUNT_LINK_TYPE_ALIASES = {
  konami: 'konami_id',
  konami_id: 'konami_id',
  'konami id': 'konami_id',
  'konami id only': 'konami_id',
  google: 'google_play',
  google_play: 'google_play',
  'google play': 'google_play',
  googleplay: 'google_play',
  apple: 'apple',
  'apple id': 'apple',
  facebook: 'facebook',
  fb: 'facebook',
  other: 'other',
};

export const DISPUTE_REASON_OPTIONS = [
  { value: 'cannot log in', label: 'Cannot log in' },
  { value: 'wrong account details', label: 'Wrong account details' },
  { value: 'account differs from listing', label: 'Account differs from listing' },
  { value: 'code not provided', label: 'Code not provided' },
  { value: 'other', label: 'Other' },
];

export function disputeReasonLabel(reason) {
  const key = String(reason || '').trim().toLowerCase();
  const match = DISPUTE_REASON_OPTIONS.find((option) => option.value === key);
  return match ? match.label : String(reason || '').trim();
}

export const MAX_DISPUTE_EVIDENCE = 3;
export const MAX_EVIDENCE_FILE_MB = 5;
export const EVIDENCE_ACCEPT = 'image/jpeg,image/png,image/webp';

export function normalizeAccountLinkType(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!raw) return '';
  return ACCOUNT_LINK_TYPE_ALIASES[raw] || '';
}

export function accountLinkTypeLabel(value) {
  const type = normalizeAccountLinkType(value);
  return type ? ACCOUNT_LINK_TYPE_LABELS[type] : '';
}

export function requiresUnlinkAcknowledgment(value) {
  const type = normalizeAccountLinkType(value);
  return Boolean(type && type !== 'konami_id');
}

export function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

export function stageIndex(stage) {
  return HANDOVER_STAGES.indexOf(stage);
}

export function stageTimestampMs(order = {}, stage) {
  const map = order && order.handoverStages;
  const entry = map && typeof map === 'object' ? map[stage] : null;
  if (entry && typeof entry === 'object') {
    const at = toMillis(entry.at);
    if (at != null) return at;
  }
  if (stage === 'payment_confirmed') return toMillis(order.paidAt);
  if (stage === 'seller_shared_login') {
    return toMillis(order.credentialsSubmittedAt) ?? toMillis(order.sellerSharedLoginAt);
  }
  if (stage === 'buyer_logged_in') return toMillis(order.buyerLoggedInAt);
  if (stage === 'buyer_changed_credentials') return toMillis(order.buyerChangedCredentialsAt);
  if (stage === 'handover_done') {
    return (
      toMillis(order.verificationStartedAt) ??
      toMillis(order.credentialsRevealedAt) ??
      toMillis(order.handoverDoneAt)
    );
  }
  return null;
}

export function stageActor(order = {}, stage) {
  const entry = order && order.handoverStages && order.handoverStages[stage];
  if (entry && typeof entry === 'object') {
    return { name: entry.name || '', role: entry.role || '', by: entry.by || '' };
  }
  return { name: '', role: '', by: '' };
}

/**
 * Latest handover stage reached. Prefers explicit handoverStage / map fields,
 * then infers the equivalent stage for legacy orders.
 */
export function normalizeHandoverStage(order = {}) {
  if (!order || typeof order !== 'object') return '';
  let stage = HANDOVER_STAGES.includes(order.handoverStage) ? order.handoverStage : '';
  const map = order.handoverStages;
  if (map && typeof map === 'object') {
    HANDOVER_STAGES.forEach((candidate) => {
      const entry = map[candidate];
      if (entry && (typeof entry !== 'object' || entry.at || entry.by)) {
        if (stageIndex(candidate) > stageIndex(stage)) stage = candidate;
      }
    });
  }
  if (stage) return stage;

  const status = order.status;
  if (order.verificationStartedAt || order.credentialsRevealedAt || order.verificationDeadline) {
    return 'handover_done';
  }
  if (status === 'completed') return 'handover_done';
  if (order.credentialsSubmittedAt || order.delivery || status === 'credentials_submitted' || status === 'in_transfer') {
    return 'seller_shared_login';
  }
  const paid =
    order.paymentStatus === 'paid' ||
    Boolean(order.paidAt) ||
    ['payment_confirmed', 'awaiting_seller_delivery', 'disputed', 'refunded'].includes(status);
  return paid ? 'payment_confirmed' : '';
}

export function hasReachedStage(order = {}, stage) {
  return stageIndex(normalizeHandoverStage(order)) >= stageIndex(stage);
}

/** Whether the 30-minute inspection window has been started (Handover done). */
export function hasHandoverDone(order = {}) {
  return stageTimestampMs(order, 'handover_done') != null || hasReachedStage(order, 'handover_done');
}

// Admin handover progress thresholds, mirrored from the backend
// (backend/src/services/handoverProgress.js):
//   • orange once 1 hour passes after payment without `seller_shared_login`
//   • red once 5 hours pass after payment without `seller_shared_login`
//   • needs attention when `handover_done` has an open 30-minute window
export const HANDOVER_LOGIN_ALERT_MS = 60 * 60 * 1000;
export const HANDOVER_LOGIN_OVERDUE_MS = 5 * 60 * 60 * 1000;
export const VERIFICATION_WINDOW_MS = 30 * 60 * 1000;

const TERMINAL_ORDER_STATUSES = new Set([
  'refunded',
  'payment_failed',
  'cancelled',
  'expired',
  'pending_payment',
]);

const OPTIONAL_STAGES = new Set(['buyer_logged_in', 'buyer_changed_credentials']);

function verificationStartMsOf(order = {}) {
  const explicit =
    toMillis(order.verificationStartedAt) ?? toMillis(order.credentialsRevealedAt);
  if (explicit != null) return explicit;
  const deadline = toMillis(order.verificationDeadline);
  return deadline != null ? deadline - VERIFICATION_WINDOW_MS : null;
}

function verificationDeadlineMsOf(order = {}) {
  const stored = toMillis(order.verificationDeadline);
  const started = verificationStartMsOf(order);
  const derived = started != null ? started + VERIFICATION_WINDOW_MS : null;
  if (stored == null) return derived;
  return derived == null ? stored : Math.max(stored, derived);
}

/** Human elapsed duration, e.g. "just now", "45m", "1h 25m", "2d 3h". */
export function formatElapsedSince(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return '';
  const totalMinutes = Math.floor(Math.max(0, Number(ms)) / 60000);
  if (totalMinutes < 1) return 'just now';
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days}d ${remHours}h` : `${days}d`;
}

/** Human countdown for the remaining inspection window, e.g. "18m 20s". */
export function formatRemainingTime(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return '';
  const totalSeconds = Math.max(0, Math.ceil(Number(ms) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes ? `${hours}h ${remMinutes}m` : `${hours}h`;
}

/**
 * Full handover progress snapshot for one order/account, matching the backend
 * `handoverProgress()` service. Accepts both order payloads (`status`) and Sold
 * Accounts payloads (`status: 'sold'` plus `orderStatus`).
 */
export function handoverProgressOf(order = {}, nowMs = Date.now()) {
  const safe = order && typeof order === 'object' ? order : {};
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();

  // Sold Accounts entries keep the legacy `status: 'sold'` while the real
  // lifecycle status lives in `orderStatus`; use whichever is canonical.
  const effective = {
    ...safe,
    status: safe.orderStatus || safe.status,
  };
  const lifecycleStatus = String(safe.orderStatus || safe.status || '').toLowerCase();
  const disputeStatus = String(safe.disputeStatus || '').toLowerCase();
  const disputed =
    lifecycleStatus === 'disputed' ||
    safe.disputed === true ||
    disputeStatus === 'open' ||
    disputeStatus === 'under_review';

  const stage = normalizeHandoverStage(effective);
  const stages = HANDOVER_STAGES.map((name) => {
    const entry =
      safe.handoverStages && typeof safe.handoverStages === 'object' && safe.handoverStages[name]
        ? safe.handoverStages[name]
        : {};
    const atMs = stageTimestampMs(effective, name);
    return {
      stage: name,
      label: HANDOVER_STAGE_LABELS[name] || name,
      atMs,
      reached: atMs != null,
      optional: OPTIONAL_STAGES.has(name),
      by: entry.by || '',
      role: entry.role || '',
      name: entry.name || '',
    };
  });

  const paidAtMs =
    toMillis(safe.paidAt) ?? toMillis(safe.createdAt) ?? toMillis(safe.soldAt) ?? null;
  const elapsedMs =
    paidAtMs != null && Number.isFinite(paidAtMs) ? Math.max(0, now - paidAtMs) : null;
  const hoursSincePayment =
    elapsedMs != null ? Math.round((elapsedMs / (60 * 60 * 1000)) * 10) / 10 : null;

  const active =
    Boolean(order) &&
    safe.paymentConfirmed !== false &&
    !TERMINAL_ORDER_STATUSES.has(lifecycleStatus) &&
    hasReachedStage(effective, 'payment_confirmed');
  const awaitingLoginShare = active && !hasReachedStage(effective, 'seller_shared_login');

  let urgency = 'none';
  if (awaitingLoginShare && elapsedMs != null) {
    if (elapsedMs >= HANDOVER_LOGIN_OVERDUE_MS) urgency = 'red';
    else if (elapsedMs >= HANDOVER_LOGIN_ALERT_MS) urgency = 'orange';
  }

  const startedAtMs = verificationStartMsOf(effective);
  const deadlineMs = verificationDeadlineMsOf(effective);
  const verificationStatus =
    deadlineMs == null ? 'not_started' : now >= deadlineMs ? 'expired' : 'active';
  const verificationRemainingMs = deadlineMs != null ? Math.max(0, deadlineMs - now) : 0;
  const needsAttention =
    verificationStatus === 'active' && !disputed && lifecycleStatus !== 'completed';

  return {
    stage,
    stageIndex: stageIndex(stage),
    stages,
    reachedCount: stages.filter((item) => item.reached).length,
    paidAtMs,
    elapsedMs,
    hoursSincePayment,
    awaitingLoginShare,
    urgency,
    needsAttention,
    disputed,
    verificationStartedAtMs: startedAtMs,
    verificationDeadlineMs: deadlineMs,
    verificationRemainingMs,
    verificationStatus,
  };
}
