// eHub Kenya — WhatsApp-first account handover model (pure helpers).
//
// Firestore-free so the stage rules, account link types and dispute reason
// options can be unit tested without booting Firebase. Both the backend
// controllers and the admin data service read handover progress through these
// helpers so legacy orders (no handoverStage field) are interpreted the same
// everywhere.
//
// Stage order (seller and buyer actions restricted to the right party):
//   payment_confirmed          buyer paid; escrow held
//   seller_shared_login        seller shared the login (WhatsApp / on-site form)
//   buyer_logged_in            buyer: "I can log in"              (optional)
//   buyer_changed_credentials  buyer: "I changed the email and password" (optional)
//   handover_done              seller: "Handover done" -> starts 30-minute window
//
// Buyer stages are optional and never block the seller from tapping
// "Handover done" once the login has been shared.

const HANDOVER_STAGES = [
  'payment_confirmed',
  'seller_shared_login',
  'buyer_logged_in',
  'buyer_changed_credentials',
  'handover_done',
];

const HANDOVER_STAGE_LABELS = {
  payment_confirmed: 'Payment Confirmed',
  seller_shared_login: 'Seller Shared Login',
  buyer_logged_in: 'Buyer Logged In',
  buyer_changed_credentials: 'Buyer Changed Credentials',
  handover_done: 'Handover Done',
};

const STAGE_INDEX = HANDOVER_STAGES.reduce((acc, stage, index) => {
  acc[stage] = index;
  return acc;
}, {});

const ACCOUNT_LINK_TYPES = [
  { value: 'konami_id', label: 'Konami ID only' },
  { value: 'google_play', label: 'Google Play' },
  { value: 'apple', label: 'Apple' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'other', label: 'Other' },
];

const ACCOUNT_LINK_TYPE_LABELS = ACCOUNT_LINK_TYPES.reduce((acc, item) => {
  acc[item.value] = item.label;
  return acc;
}, {});

const ACCOUNT_LINK_TYPE_ALIASES = {
  konami: 'konami_id',
  konami_id: 'konami_id',
  'konami id': 'konami_id',
  'konami id only': 'konami_id',
  'konami id only ': 'konami_id',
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

const DISPUTE_REASON_OPTIONS = [
  { value: 'cannot log in', label: 'Cannot log in' },
  { value: 'wrong account details', label: 'Wrong account details' },
  { value: 'account differs from listing', label: 'Account differs from listing' },
  { value: 'code not provided', label: 'Code not provided' },
  { value: 'other', label: 'Other' },
];

const DISPUTE_REASON_VALUES = new Set(DISPUTE_REASON_OPTIONS.map((option) => option.value));

// Reasons accepted from older clients before the handover redesign.
const LEGACY_DISPUTE_REASONS = new Set([
  'wrong account details',
  'account already changed',
  'account does not match listing',
  'seller not responding',
  'other',
]);

const MAX_DISPUTE_EVIDENCE = 3;
const MAX_DISPUTE_REPLY_LENGTH = 2000;

function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeAccountLinkType(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!raw) return '';
  return ACCOUNT_LINK_TYPE_ALIASES[raw] || '';
}

function accountLinkTypeLabel(value) {
  const type = normalizeAccountLinkType(value);
  return type ? ACCOUNT_LINK_TYPE_LABELS[type] : '';
}

/** Non "Konami ID only" accounts must be unlinked before handover. */
function requiresUnlinkAcknowledgment(value) {
  const type = normalizeAccountLinkType(value);
  return Boolean(type && type !== 'konami_id');
}

function stageIndex(stage) {
  return Object.prototype.hasOwnProperty.call(STAGE_INDEX, stage) ? STAGE_INDEX[stage] : -1;
}

function stageTimestampMs(order, stage) {
  if (!order) return null;
  const map = order.handoverStages;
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

/**
 * Latest handover stage reached by an order. Prefers the explicit
 * `handoverStage` / `handoverStages` fields, then derives the equivalent stage
 * for legacy orders from the old credential/verification fields.
 */
function normalizeHandoverStage(order = {}) {
  if (!order || typeof order !== 'object') return '';
  let stage = HANDOVER_STAGES.includes(order.handoverStage) ? order.handoverStage : '';

  const map = order.handoverStages;
  if (map && typeof map === 'object') {
    HANDOVER_STAGES.forEach((candidate) => {
      const entry = map[candidate];
      if (entry && (typeof entry !== 'object' || entry.at)) {
        if (stageIndex(candidate) > stageIndex(stage)) stage = candidate;
      }
    });
  }
  if (stage) return stage;

  if (order.verificationStartedAt || order.credentialsRevealedAt || order.verificationDeadline) {
    return 'handover_done';
  }
  if (order.status === 'completed') return 'handover_done';
  if (
    order.credentialsSubmittedAt ||
    order.delivery ||
    order.status === 'credentials_submitted'
  ) {
    return 'seller_shared_login';
  }
  const paid =
    order.paymentStatus === 'paid' ||
    Boolean(order.paidAt) ||
    ['awaiting_seller_delivery', 'disputed', 'refunded'].includes(order.status);
  return paid ? 'payment_confirmed' : '';
}

function hasReachedStage(order, stage) {
  return stageIndex(normalizeHandoverStage(order)) >= stageIndex(stage);
}

function isValidDisputeReason(reason) {
  const key = String(reason || '').trim().toLowerCase();
  return DISPUTE_REASON_VALUES.has(key) || LEGACY_DISPUTE_REASONS.has(key);
}

function disputeReasonLabel(reason) {
  const key = String(reason || '').trim().toLowerCase();
  const match = DISPUTE_REASON_OPTIONS.find((option) => option.value === key);
  return match ? match.label : String(reason || '').trim();
}

/**
 * Merge one stage into the order's handoverStages map and advance
 * `handoverStage` monotonically. `at` is expected to be a Firestore Timestamp
 * (or millisecond number) supplied by the caller. Existing stage entries are
 * never overwritten, so the first tap wins.
 */
function buildHandoverStageUpdate(order = {}, stage, actor = {}, at = null) {
  const map = {};
  const existing = order && typeof order.handoverStages === 'object' && order.handoverStages
    ? order.handoverStages
    : {};
  Object.keys(existing).forEach((key) => {
    map[key] = existing[key];
  });
  if (!map[stage] || !map[stage].at) {
    map[stage] = {
      at,
      by: String(actor.uid || actor.by || ''),
      role: String(actor.role || ''),
      name: String(actor.name || ''),
    };
  }
  const current = normalizeHandoverStage(order);
  const next = stageIndex(stage) > stageIndex(current) ? stage : current || stage;
  return { handoverStage: next, handoverStages: map, stageEntry: map[stage] };
}

function sanitizeEvidenceUrls(value, max = MAX_DISPUTE_EVIDENCE) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const urls = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const url = item.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
    if (urls.length >= max) break;
  }
  return urls;
}

function sanitizeHandoverStages(map) {
  const result = {};
  HANDOVER_STAGES.forEach((stage) => {
    const entry = map && typeof map === 'object' ? map[stage] : null;
    result[stage] = entry && typeof entry === 'object' && entry.at
      ? { at: entry.at, by: typeof entry.by === 'string' ? entry.by : '' }
      : null;
  });
  return result;
}

function sanitizeSellerReplies(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((reply) => reply && typeof reply === 'object')
    .map((reply) => ({
      id: String(reply.id || ''),
      message: String(reply.message || '').slice(0, MAX_DISPUTE_REPLY_LENGTH),
      evidence: sanitizeEvidenceUrls(reply.evidence),
      by: String(reply.by || ''),
      name: String(reply.name || ''),
      at: reply.at || null,
    }));
}

module.exports = {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  STAGE_INDEX,
  ACCOUNT_LINK_TYPES,
  ACCOUNT_LINK_TYPE_LABELS,
  DISPUTE_REASON_OPTIONS,
  DISPUTE_REASON_VALUES,
  MAX_DISPUTE_EVIDENCE,
  MAX_DISPUTE_REPLY_LENGTH,
  toMillis,
  normalizeAccountLinkType,
  accountLinkTypeLabel,
  requiresUnlinkAcknowledgment,
  stageIndex,
  stageTimestampMs,
  normalizeHandoverStage,
  hasReachedStage,
  isValidDisputeReason,
  disputeReasonLabel,
  buildHandoverStageUpdate,
  sanitizeEvidenceUrls,
  sanitizeHandoverStages,
  sanitizeSellerReplies,
};
