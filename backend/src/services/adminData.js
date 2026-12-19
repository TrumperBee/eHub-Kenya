const { admin, adminDb } = require('./firebaseAdmin');
const { canonicalStatus } = require('./orderStateMachine');
const { platformFee } = require('../utils/payouts');
const {
  SOLD_ACCOUNT_FILTERS,
  SOLD_ACCOUNT_ORDER_STAGES,
  STAGE_LABELS,
  normalizeSoldAccountFilter,
  isSoldAccountOrder,
  deriveSoldAccountStage,
  isCredentialsSubmitted,
  soldAccountWaitInfo,
  accountMatchesFilter,
  accountMatchesSearch,
  buildSoldAccountCounts,
} = require('./soldAccountHelpers');
const {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  toMillis,
  normalizeAccountLinkType,
  accountLinkTypeLabel,
  requiresUnlinkAcknowledgment,
  normalizeHandoverStage,
  stageTimestampMs,
  sanitizeEvidenceUrls,
  sanitizeSellerReplies,
  disputeReasonLabel,
} = require('./handoverStages');
const { handoverProgress } = require('./handoverProgress');

/**
 * SHARED ADMIN DATA SOURCE
 * ------------------------
 * Both the super admin console (/api/admin/*) and the marketplace admin
 * Control Centre (/api/marketplace-admin/*) read Orders, Payouts, Sold
 * Accounts and Overview from the functions in this module. Keeping one set of
 * queries (Admin SDK, no client security-rule or orderBy-field surprises) and
 * one set of status labels guarantees both dashboards show identical figures.
 */

const PLATFORM_FEE_DOC = 'settings/platformFee';

// Canonical stored order status values. Legacy aliases (payment_confirmed,
// in_transfer, payment_pending, pending, awaiting, verifying, awaiting_admin)
// are normalised to these before being returned or filtered.
const ORDER_STATUSES = [
  'pending_payment',
  'awaiting_seller_delivery',
  'credentials_submitted',
  'completed',
  'disputed',
  'payment_failed',
  'refunded',
  'expired',
  'cancelled',
];

const ORDER_STATUS_LABELS = {
  pending_payment: 'Pending Payment',
  awaiting_seller_delivery: 'Awaiting Login Share',
  credentials_submitted: 'Login Shared',
  completed: 'Completed',
  disputed: 'Disputed',
  payment_failed: 'Payment Failed',
  refunded: 'Refunded',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

// Legacy status/filter names that may still arrive from old links or scripts.
// Everything new uses the canonical values above.
const LEGACY_STATUS_ALIASES = {
  pending: 'pending_payment',
  payment_pending: 'pending_payment',
  awaiting: 'awaiting_seller_delivery',
  verifying: 'awaiting_seller_delivery',
  payment_confirmed: 'awaiting_seller_delivery',
  in_transfer: 'credentials_submitted',
  awaiting_admin: 'disputed',
};

function canonicalOrderStatus(status) {
  if (!status) return '';
  const value = String(status);
  return canonicalStatus(LEGACY_STATUS_ALIASES[value] || value);
}

function statusLabel(status) {
  if (!status) return 'Unknown';
  if (ORDER_STATUS_LABELS[status]) return ORDER_STATUS_LABELS[status];
  return String(status)
    .split('_')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function normalizeFilterStatus(status) {
  if (!status || status === 'all') return null;
  return canonicalOrderStatus(status);
}

/**
 * Platform fee comes from settings/platformFee.feePercent (default 0). The
 * super admin can edit that document in the Firebase Console. No dashboard
 * hardcodes a percentage: all of them use this value.
 */
async function getPlatformFeePercent() {
  try {
    const ref = adminDb.doc(PLATFORM_FEE_DOC);
    const snap = await ref.get();
    if (!snap.exists) {
      // Seed the document on first read so it is editable in the Console.
      await ref
        .set({
          feePercent: 0,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        })
        .catch(() => {});
      return 0;
    }
    const feePercent = Number(snap.data().feePercent);
    return Number.isFinite(feePercent) && feePercent > 0 ? feePercent : 0;
  } catch (err) {
    console.error('Failed to read platform fee settings:', err.message);
    return 0;
  }
}

function calculateFee(amount, feePercent) {
  return platformFee(amount, feePercent);
}

function timestampMs(value) {
  if (!value) return 0;
  if (typeof value.toDate === 'function') {
    try {
      const ms = value.toDate().getTime();
      return Number.isFinite(ms) ? ms : 0;
    } catch {
      return 0;
    }
  }
  if (typeof value.toMillis === 'function') {
    try {
      const ms = value.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    } catch {
      return 0;
    }
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'object' && typeof value.seconds === 'number') {
    return value.seconds * 1000;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function isoDateOrNull(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') {
    try {
      const date = value.toDate();
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    } catch {
      return null;
    }
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function createdMsOf(record = {}) {
  return (
    timestampMs(record.createdAt) ||
    timestampMs(record.paidAt) ||
    timestampMs(record.updatedAt) ||
    timestampMs(record.completedAt) ||
    timestampMs(record.resolvedAt) ||
    0
  );
}

function completedMsOf(record = {}) {
  return (
    timestampMs(record.completedAt) ||
    timestampMs(record.resolvedAt) ||
    timestampMs(record.updatedAt) ||
    timestampMs(record.paidAt) ||
    timestampMs(record.createdAt) ||
    0
  );
}

async function getPendingSellerUids() {
  const [applicationsSnap, usersSnap] = await Promise.all([
    adminDb.collection('sellerApplications').where('status', '==', 'pending').get(),
    adminDb.collection('users').where('sellerStatus', '==', 'pending').get(),
  ]);
  const uids = new Set();
  applicationsSnap.docs.forEach((doc) => uids.add(doc.id));
  usersSnap.docs.forEach((doc) => uids.add(doc.id));
  return [...uids];
}

async function getSellerApplication(uid) {
  try {
    const snap = await adminDb.doc(`sellerApplications/${uid}`).get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  } catch {
    return null;
  }
}

async function loadUserDirectory(uids) {
  const profiles = new Map();
  const contacts = new Map();
  const unique = [...new Set(uids.filter(Boolean))];
  await Promise.all(
    unique.map(async (uid) => {
      const [profileSnap, contactSnap] = await Promise.all([
        adminDb.doc(`users/${uid}`).get().catch(() => null),
        adminDb.doc(`users/${uid}/private/contact`).get().catch(() => null),
      ]);
      if (profileSnap?.exists) profiles.set(uid, profileSnap.data());
      if (contactSnap?.exists) contacts.set(uid, contactSnap.data());
    })
  );
  return { profiles, contacts };
}

/**
 * Every handover stage with its timestamp (ISO), actor uid and role. Legacy
 * orders get their equivalent timestamps inferred by stageTimestampMs so the
 * admin timeline is complete even before the handoverStage field existed.
 */
function buildHandoverStagesView(raw = {}) {
  const map = raw.handoverStages && typeof raw.handoverStages === 'object' ? raw.handoverStages : {};
  const view = {};
  HANDOVER_STAGES.forEach((stage) => {
    const entry = map[stage] && typeof map[stage] === 'object' ? map[stage] : {};
    const ms = toMillis(entry.at) ?? stageTimestampMs(raw, stage);
    view[stage] = {
      stage,
      label: HANDOVER_STAGE_LABELS[stage] || stage,
      at: isoDateOrNull(ms),
      atMs: ms || 0,
      by: typeof entry.by === 'string' ? entry.by : '',
      role: typeof entry.role === 'string' ? entry.role : '',
      name: typeof entry.name === 'string' ? entry.name : '',
    };
  });
  return view;
}

/**
 * Serialisable handover progress for API responses: every stage with its ISO
 * time, elapsed time since payment, the 1h orange / 5h red urgency level and
 * the open-window "needs attention" flag. Both dashboards consume this same
 * shape so their progress bars cannot disagree.
 */
function buildHandoverProgressView(progress = {}) {
  return {
    stage: progress.stage || '',
    stageIndex: Number.isInteger(progress.stageIndex) ? progress.stageIndex : -1,
    stages: (progress.stages || []).map((stage) => ({
      stage: stage.stage,
      label: stage.label,
      at: isoDateOrNull(stage.atMs),
      atMs: stage.atMs || 0,
      reached: Boolean(stage.reached),
      optional: Boolean(stage.optional),
      by: stage.by || '',
      role: stage.role || '',
      name: stage.name || '',
    })),
    paidAt: isoDateOrNull(progress.paidAtMs),
    paidAtMs: progress.paidAtMs || 0,
    elapsedMs: progress.elapsedMs,
    hoursSincePayment: progress.hoursSincePayment,
    awaitingLoginShare: Boolean(progress.awaitingLoginShare),
    urgency: progress.urgency || 'none',
    needsAttention: Boolean(progress.needsAttention),
    verificationStartedAt: isoDateOrNull(progress.verificationStartedAtMs),
    verificationDeadline: isoDateOrNull(progress.verificationDeadlineMs),
    verificationRemainingMs: progress.verificationRemainingMs || 0,
    verificationStatus: progress.verificationStatus || 'not_started',
  };
}

function accountLinkFields(raw = {}, context = {}) {
  const type = normalizeAccountLinkType(
    raw.listingAccountLinkType ||
      raw.accountLinkType ||
      context.accountLinkType ||
      ''
  );
  return {
    accountLinkType: type,
    accountLinkTypeLabel: type ? accountLinkTypeLabel(type) : '',
    linkedElsewhere: requiresUnlinkAcknowledgment(type),
  };
}

function decorateOrder(docId, raw = {}, context = {}) {
  const { feePercent = 0, profiles = new Map(), contacts = new Map() } = context;
  const status = canonicalOrderStatus(raw.status) || raw.status || '';
  const handoverStage = normalizeHandoverStage({ ...raw, status });
  const handoverStages = buildHandoverStagesView(raw);
  const progress = handoverProgress({ ...raw, status }, context.nowMs ?? Date.now());
  const linkFields = accountLinkFields(raw, context);
  const buyerProfile = profiles.get(raw.buyerId) || {};
  const sellerProfile = profiles.get(raw.sellerId) || {};
  const buyerContact = contacts.get(raw.buyerId) || {};
  const sellerContact = contacts.get(raw.sellerId) || {};

  const buyerUsername =
    raw.buyerUsername ||
    buyerProfile.username ||
    buyerProfile.displayName ||
    raw.buyerDisplayName ||
    '';
  const buyerDisplayName =
    raw.buyerDisplayName ||
    buyerProfile.displayName ||
    buyerProfile.username ||
    buyerContact.displayName ||
    '';
  const buyerName = buyerDisplayName || buyerUsername || '';
  const buyerPhone =
    raw.buyerPhone ||
    buyerContact.phoneNumber ||
    buyerContact.whatsappNumber ||
    buyerProfile.phoneNumber ||
    '';
  const buyerEmail =
    raw.buyerEmail || buyerContact.email || buyerProfile.email || '';

  const sellerUsername =
    raw.sellerUsername ||
    sellerProfile.username ||
    sellerProfile.displayName ||
    raw.sellerDisplayName ||
    '';
  const sellerDisplayName =
    raw.sellerDisplayName ||
    sellerProfile.displayName ||
    sellerProfile.username ||
    sellerContact.displayName ||
    '';
  const sellerName = sellerDisplayName || sellerUsername || '';
  const sellerPhone =
    raw.sellerPhone ||
    sellerContact.phoneNumber ||
    sellerContact.whatsappNumber ||
    sellerProfile.phoneNumber ||
    sellerProfile.sellerPhone ||
    '';
  const sellerEmail =
    raw.sellerEmail || sellerContact.email || sellerProfile.email || '';

  const amount = Number(raw.amount) || 0;
  const fee = calculateFee(amount, feePercent);
  const sellerAmount = amount - fee;

  return {
    id: docId,
    shortId: String(docId).slice(0, 8).toUpperCase(),
    status,
    statusLabel: statusLabel(status),
    rawStatus: raw.status || '',
    paymentStatus: raw.paymentStatus || '',
    escrowStatus: raw.escrowStatus || '',
    buyerId: raw.buyerId || '',
    sellerId: raw.sellerId || '',
    listingId: raw.listingId || '',
    listingTitle: raw.listingTitle || '',
    listingDescription: raw.listingDescription || '',
    listingPhotos: Array.isArray(raw.listingPhotos) ? raw.listingPhotos : [],
    buyerUsername,
    sellerUsername,
    buyerDisplayName,
    sellerDisplayName,
    buyerName,
    sellerName,
    buyerPhone,
    sellerPhone,
    sellerWhatsapp:
      raw.sellerWhatsapp ||
      sellerContact.whatsappNumber ||
      sellerContact.sellerWhatsapp ||
      '',
    buyerEmail,
    sellerEmail,
    amount,
    fee,
    platformFee: fee,
    sellerAmount,
    payoutAmount: sellerAmount,
    platformFeePercent: feePercent,
    sellerPaid: raw.sellerPaid === true,
    sellerPaidAt: isoDateOrNull(raw.sellerPaidAt),
    sellerPaidBy: raw.sellerPaidBy || '',
    disputed: status === 'disputed',
    disputeStatus: raw.disputeStatus || '',
    disputeReason: raw.disputeReason || '',
    disputeReasonLabel: raw.disputeReason ? disputeReasonLabel(raw.disputeReason) : '',
    disputeDetails: raw.disputeDetails || '',
    disputeEvidence: sanitizeEvidenceUrls(raw.disputeEvidence),
    disputeReplies: sanitizeSellerReplies(raw.disputeReplies),
    disputedBy: raw.disputedBy || raw.disputeRaisedBy || '',
    handoverStage,
    handoverStageLabel: HANDOVER_STAGE_LABELS[handoverStage] || '',
    handoverStages,
    handoverProgress: buildHandoverProgressView(progress),
    handoverUrgency: progress.urgency,
    needsAttention: progress.needsAttention,
    accountLinkType: linkFields.accountLinkType,
    accountLinkTypeLabel: linkFields.accountLinkTypeLabel,
    linkedElsewhere: linkFields.linkedElsewhere,
    unlinkAcknowledged: raw.unlinkAcknowledged === true,
    sellerTier: raw.sellerTier || sellerProfile.sellerTier || '',
    credentials: raw.delivery
      ? {
          email: raw.delivery.accountEmail || '',
          password: raw.delivery.accountPassword || '',
        }
      : null,
    paymentReference: raw.paymentReference || '',
    paymentProvider: raw.paymentProvider || 'zetupay',
    paymentChannel: raw.paymentChannel || '',
    paymentPhone: raw.paymentPhone || raw.phone || '',
    paymentTransactionId:
      raw.paymentTransactionId || raw.zetupayTransactionId || '',
    zetupayReference: raw.zetupayReference || '',
    zetupayTransactionId:
      raw.zetupayTransactionId || raw.paymentTransactionId || '',
    createdAt: isoDateOrNull(raw.createdAt),
    paidAt: isoDateOrNull(raw.paidAt),
    credentialsSubmittedAt: isoDateOrNull(raw.credentialsSubmittedAt),
    sellerSharedLoginAt: isoDateOrNull(raw.sellerSharedLoginAt || raw.credentialsSubmittedAt),
    buyerLoggedInAt: isoDateOrNull(raw.buyerLoggedInAt),
    buyerChangedCredentialsAt: isoDateOrNull(raw.buyerChangedCredentialsAt),
    handoverDoneAt: isoDateOrNull(raw.handoverDoneAt || stageTimestampMs(raw, 'handover_done')),
    completedAt: isoDateOrNull(raw.completedAt),
    resolvedAt: isoDateOrNull(raw.resolvedAt),
    updatedAt: isoDateOrNull(raw.updatedAt),
    verificationStartedAt: isoDateOrNull(raw.verificationStartedAt),
    verificationDeadline: isoDateOrNull(raw.verificationDeadline),
    disputedAt: isoDateOrNull(raw.disputedAt || raw.disputeRaisedAt),
    // Sort keys are stripped before returning from route responses.
    _createdMs: createdMsOf(raw),
    _completedMs: completedMsOf(raw),
    _updatedMs:
      timestampMs(raw.updatedAt) ||
      timestampMs(raw.createdAt) ||
      timestampMs(raw.completedAt) ||
      timestampMs(raw.paidAt) ||
      0,
  };
}

function stripInternal(order) {
  const { _createdMs, _completedMs, _updatedMs, ...publicOrder } = order;
  return publicOrder;
}

/**
 * Loads every order with buyer/seller display data, the platform fee from
 * settings/platformFee, and the canonical status. Both dashboards share this
 * loader, so an order cannot appear in one and be hidden from the other
 * (client-side orderBy('createdAt') used to drop legacy documents that did
 * not carry the field).
 */
async function loadAllOrders() {
  const [ordersSnap, feePercent] = await Promise.all([
    adminDb.collection('orders').get(),
    getPlatformFeePercent(),
  ]);

  const uids = [];
  ordersSnap.docs.forEach((doc) => {
    const data = doc.data() || {};
    if (data.buyerId) uids.push(data.buyerId);
    if (data.sellerId) uids.push(data.sellerId);
  });
  const { profiles, contacts } = await loadUserDirectory(uids);
  const context = { feePercent, profiles, contacts, nowMs: Date.now() };

  const orders = ordersSnap.docs.map((doc) => decorateOrder(doc.id, doc.data() || {}, context));
  orders.sort((a, b) => b._createdMs - a._createdMs);
  return { orders, feePercent };
}

function buildStatusCounts(orders = []) {
  const counts = {};
  ORDER_STATUSES.forEach((status) => {
    counts[status] = 0;
  });
  orders.forEach((order) => {
    counts[order.status] = (counts[order.status] || 0) + 1;
  });
  return counts;
}

/**
 * GET orders (shared by /api/admin/orders and /api/marketplace-admin/orders
 * and /dashboard/orders).
 *
 * filters: { status?, search?, limit? }
 */
async function getOrders(filters = {}) {
  const { orders, feePercent } = await loadAllOrders();
  const statusCounts = buildStatusCounts(orders);

  const requestedStatus = normalizeFilterStatus(filters.status);
  const search = String(filters.search || '').trim().toLowerCase();

  let result = orders;
  if (requestedStatus) {
    result = result.filter((order) => order.status === requestedStatus);
  }
  if (search) {
    result = result.filter((order) => {
      const haystack = [
        order.id,
        order.shortId,
        order.listingTitle,
        order.buyerName,
        order.buyerUsername,
        order.buyerEmail,
        order.sellerName,
        order.sellerUsername,
        order.sellerEmail,
        order.paymentReference,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(search);
    });
  }
  const parsedLimit = Number.parseInt(filters.limit, 10);
  if (Number.isFinite(parsedLimit) && parsedLimit > 0) {
    result = result.slice(0, parsedLimit);
  }

  return {
    success: true,
    orders: result.map(stripInternal),
    total: result.length,
    allOrders: orders.length,
    statusCounts: { all: orders.length, ...statusCounts },
    statusOptions: ORDER_STATUSES.map((status) => ({
      value: status,
      label: statusLabel(status),
      count: statusCounts[status] || 0,
    })),
    platformFeePercent: feePercent,
  };
}

function buildPayouts(orders = []) {
  return orders
    .filter((order) => order.status === 'completed' && order.sellerPaid !== true)
    .sort((a, b) => a._completedMs - b._completedMs)
    .map((order) => ({
      id: order.id,
      shortId: order.shortId,
      orderId: order.id,
      listingTitle: order.listingTitle || 'Listing',
      amount: order.amount,
      fee: order.fee,
      platformFee: order.fee,
      payoutAmount: order.payoutAmount,
      platformFeePercent: order.platformFeePercent,
      sellerId: order.sellerId,
      sellerDisplayName: order.sellerDisplayName,
      sellerName: order.sellerDisplayName || order.sellerUsername || '',
      sellerUsername: order.sellerUsername,
      sellerPhone: order.sellerPhone,
      sellerEmail: order.sellerEmail,
      mpesaPhone: order.sellerPhone,
      mpesaName: order.sellerDisplayName,
      buyerId: order.buyerId,
      buyerUsername: order.buyerUsername,
      buyerName: order.buyerName,
      buyerDisplayName: order.buyerDisplayName,
      orderStatus: order.status,
      orderStatusLabel: order.statusLabel,
      status: 'pending',
      statusLabel: 'Pending',
      payoutStatus: 'pending',
      sellerPaid: false,
      requestedAt: order.completedAt || order.createdAt,
      completedAt: order.completedAt,
      resolvedAt: order.resolvedAt,
      updatedAt: order.updatedAt,
      createdAt: order.createdAt,
      paymentReference: order.paymentReference,
    }));
}

async function getPayouts() {
  const { orders, feePercent } = await loadAllOrders();
  const payouts = buildPayouts(orders);
  const totalPending = payouts.reduce((sum, payout) => sum + payout.payoutAmount, 0);
  const totalFees = payouts.reduce((sum, payout) => sum + payout.platformFee, 0);
  return {
    success: true,
    payouts,
    totalPending,
    totalFees,
    count: payouts.length,
    platformFeePercent: feePercent,
    statusLabel: statusLabel('completed'),
  };
}

function firstText(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function firstNumber(...values) {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function photoList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((photo) => typeof photo === 'string' && photo.trim())
    .map((photo) => photo.trim())
    .slice(0, 5);
}

/**
 * Sold accounts = paid orders (awaiting login share, login shared/checking account,
 * buyer verifying, completed or disputed) enriched with the listing snapshot
 * stored on the order, falling back to the live listing document. A listing
 * that is marked sold without a paid order row is still returned so legacy
 * data cannot disappear.
 *
 * Both dashboards call this one function (via /api/admin/sold-accounts and
 * /api/marketplace-admin/sold-accounts), so the cards and figures match.
 * Credential values are never included here - only a submitted yes/no flag.
 *
 * filters: { filter? | stage? | status?, search? }
 */
async function getSoldAccounts(filters = {}) {
  const nowMs = Date.now();
  const [ordersSnap, listingsSnap, feePercent] = await Promise.all([
    adminDb.collection('orders').get(),
    adminDb.collection('listings').get(),
    getPlatformFeePercent(),
  ]);

  const listingsById = new Map();
  listingsSnap.docs.forEach((doc) => listingsById.set(doc.id, doc.data() || {}));

  // Latest paid order per listing; orders without a listingId stay standalone.
  const paidOrderByListing = new Map();
  const refundedListingIds = new Set();
  const standalonePaidOrders = [];
  ordersSnap.docs.forEach((doc) => {
    const raw = doc.data() || {};
    const orderStatus = canonicalOrderStatus(raw.status);
    if (orderStatus === 'refunded' && raw.listingId) {
      refundedListingIds.add(raw.listingId);
      return;
    }
    if (!isSoldAccountOrder(raw, orderStatus)) return;
    const ms = createdMsOf(raw);
    const entry = { id: doc.id, raw, orderStatus, ms };
    if (raw.listingId) {
      const existing = paidOrderByListing.get(raw.listingId);
      if (!existing || ms > existing.ms) paidOrderByListing.set(raw.listingId, entry);
    } else {
      standalonePaidOrders.push(entry);
    }
  });

  const entries = [];
  paidOrderByListing.forEach((orderEntry, listingId) => {
    entries.push({ listingId, orderEntry, listing: listingsById.get(listingId) || null });
  });
  standalonePaidOrders.forEach((orderEntry) => {
    entries.push({ listingId: '', orderEntry, listing: null });
  });
  listingsSnap.docs.forEach((doc) => {
    const listing = doc.data() || {};
    if (listing.status !== 'sold') return;
    if (paidOrderByListing.has(doc.id)) return;
    // A refunded sale is reversed even if the listing document still says sold.
    if (refundedListingIds.has(doc.id)) return;
    entries.push({ listingId: doc.id, orderEntry: null, listing });
  });

  const uids = [];
  entries.forEach(({ listingId, orderEntry, listing }) => {
    if (orderEntry?.raw?.buyerId) uids.push(orderEntry.raw.buyerId);
    if (orderEntry?.raw?.sellerId) uids.push(orderEntry.raw.sellerId);
    if (listing?.sellerId) uids.push(listing.sellerId);
    if (listingId) {
      const order = orderEntry?.raw || {};
      if (!order.buyerId && listing?.soldTo) uids.push(listing.soldTo);
    }
  });
  const { profiles, contacts } = await loadUserDirectory(uids);

  const allAccounts = entries.map(({ listingId, orderEntry, listing }) => {
    const listingData = listing || {};
    const order = orderEntry?.raw || {};
    const orderId = orderEntry?.id || '';
    const orderStatus = orderEntry?.orderStatus || '';

    // Snapshot on the order wins; live listing fills gaps for older orders.
    const title = firstText(order.listingTitle, listingData.title);
    const description = firstText(order.listingDescription, listingData.description);
    const orderPhotos = photoList(order.listingPhotos);
    const photos = orderPhotos.length ? orderPhotos : photoList(listingData.photos);
    const price = firstNumber(order.listingPrice, listingData.price);
    const tier = firstText(order.listingTier, listingData.tier);
    const platform = firstText(order.listingPlatform, listingData.platform);
    const division = firstText(order.listingDivision, listingData.division);
    const level = firstText(
      order.listingLevel,
      listingData.level,
      listingData.overallRating
    );
    const goldCoins = firstNumber(order.listingGoldCoins, listingData.goldCoins);
    const gp = firstNumber(order.listingGp, listingData.gp);
    const featuredPlayers = Array.isArray(order.listingFeaturedPlayers) &&
      order.listingFeaturedPlayers.length
      ? order.listingFeaturedPlayers
      : Array.isArray(listingData.featuredPlayers)
        ? listingData.featuredPlayers
        : [];

    const sellerId = firstText(listingData.sellerId, order.sellerId);
    const buyerId = firstText(order.buyerId, listingData.soldTo);
    const sellerProfile = profiles.get(sellerId) || {};
    const sellerContact = contacts.get(sellerId) || {};
    const buyerProfile = profiles.get(buyerId) || {};
    const buyerContact = contacts.get(buyerId) || {};

    const sellerUsername = firstText(
      listingData.sellerUsername,
      order.sellerUsername,
      sellerProfile.username,
      sellerProfile.displayName
    );
    const sellerName = firstText(
      listingData.sellerDisplayName,
      listingData.sellerName,
      order.sellerDisplayName,
      sellerProfile.displayName,
      sellerProfile.username,
      sellerUsername
    );
    const sellerPhone = firstText(
      order.sellerPhone,
      sellerContact.phoneNumber,
      sellerContact.whatsappNumber,
      sellerProfile.phoneNumber,
      sellerProfile.sellerPhone
    );
    const sellerWhatsapp = firstText(
      order.sellerWhatsapp,
      sellerContact.whatsappNumber,
      sellerContact.sellerWhatsapp,
      sellerPhone
    );
    const sellerTier = firstText(
      order.sellerTier,
      listingData.sellerTier,
      sellerProfile.sellerTier
    );

    const buyerUsername = firstText(
      order.buyerUsername,
      buyerProfile.username,
      buyerProfile.displayName,
      order.buyerDisplayName
    );
    const buyerName = firstText(
      order.buyerDisplayName,
      buyerProfile.displayName,
      buyerProfile.username,
      buyerUsername
    );
    const buyerPhone = firstText(
      order.buyerPhone,
      buyerContact.phoneNumber,
      buyerContact.whatsappNumber,
      buyerProfile.phoneNumber
    );

    const saleAmount = firstNumber(order.amount, order.paidAmount, price);
    const fee = calculateFee(saleAmount, feePercent);

    const stage = deriveSoldAccountStage(orderStatus, order);
    const credentialsSubmitted = isCredentialsSubmitted(orderStatus, order);
    const waitingForCredentials = stage === 'waiting_delivery' && !credentialsSubmitted;
    const handoverStage = normalizeHandoverStage({ ...order, status: orderStatus });
    const handoverStages = buildHandoverStagesView(order);
    const progress = handoverProgress(
      {
        ...order,
        status: orderStatus,
        paidAt: order.paidAt || listingData.soldAt || null,
        createdAt: order.createdAt || listingData.createdAt || null,
      },
      nowMs
    );
    const linkFields = accountLinkFields(order, {
      accountLinkType: listingData.accountLinkType || '',
    });

    const paidMs =
      timestampMs(order.paidAt) ||
      timestampMs(order.createdAt) ||
      timestampMs(listingData.soldAt) ||
      timestampMs(listingData.createdAt) ||
      0;
    const { hoursSincePayment, warning } = soldAccountWaitInfo({
      paidAtMs: paidMs,
      nowMs,
      waitingForCredentials,
    });

    const soldAtIso =
      isoDateOrNull(listingData.soldAt) ||
      isoDateOrNull(order.paidAt) ||
      isoDateOrNull(order.completedAt) ||
      isoDateOrNull(listingData.createdAt) ||
      null;

    return {
      id: listingId || orderId,
      listingId: listingId || '',
      orderId,
      shortId: orderId ? String(orderId).slice(0, 8).toUpperCase() : '',
      title,
      description,
      photos,
      division,
      level,
      tier,
      platform,
      goldCoins,
      gp,
      featuredPlayersCount: featuredPlayers.length,
      price,
      saleAmount,
      fee,
      platformFee: fee,
      platformFeePercent: feePercent,
      sellerId,
      sellerName,
      sellerUsername,
      sellerPhone,
      sellerWhatsapp,
      sellerTier,
      buyerId,
      buyerName,
      buyerUsername,
      buyerPhone,
      // Sale stage from the order lifecycle. `status`/`statusLabel` keep the
      // original "sold" shape for older consumers of this endpoint.
      status: 'sold',
      statusLabel: statusLabel('sold') || 'Sold',
      orderStatus,
      orderStatusLabel: orderStatus ? statusLabel(orderStatus) : '',
      stage,
      stageLabel: STAGE_LABELS[stage] || stageLabel(orderStatus),
      handoverStage,
      handoverStageLabel: HANDOVER_STAGE_LABELS[handoverStage] || '',
      handoverStages,
      handoverProgress: buildHandoverProgressView(progress),
      handoverUrgency: progress.urgency,
      needsAttention: progress.needsAttention,
      accountLinkType: linkFields.accountLinkType,
      accountLinkTypeLabel: linkFields.accountLinkTypeLabel,
      linkedElsewhere: linkFields.linkedElsewhere,
      unlinkAcknowledged:
        order.unlinkAcknowledged === true || listingData.unlinkAcknowledged === true,
      paymentConfirmed: Boolean(orderId),
      credentialsSubmitted,
      credentialsSubmittedAt: isoDateOrNull(order.credentialsSubmittedAt),
      sellerSharedLoginAt: isoDateOrNull(order.sellerSharedLoginAt || order.credentialsSubmittedAt),
      buyerLoggedInAt: isoDateOrNull(order.buyerLoggedInAt),
      buyerChangedCredentialsAt: isoDateOrNull(order.buyerChangedCredentialsAt),
      handoverDoneAt: isoDateOrNull(order.handoverDoneAt || handoverStages.handover_done.at),
      waitingForCredentials,
      buyerVerifying: stage === 'verifying',
      verificationStartedAt: isoDateOrNull(order.verificationStartedAt),
      verificationDeadline: isoDateOrNull(order.verificationDeadline),
      completed: stage === 'completed',
      completedAt: isoDateOrNull(order.completedAt),
      disputed: stage === 'disputed',
      disputeStatus: order.disputeStatus || '',
      disputeReason: order.disputeReason || '',
      disputeReasonLabel: order.disputeReason ? disputeReasonLabel(order.disputeReason) : '',
      disputeDetails: order.disputeDetails || '',
      disputeEvidence: sanitizeEvidenceUrls(order.disputeEvidence),
      disputeReplies: sanitizeSellerReplies(order.disputeReplies),
      paidAt: isoDateOrNull(order.paidAt),
      hoursSincePayment,
      warning,
      soldAt: soldAtIso,
      createdAt: isoDateOrNull(order.createdAt) || isoDateOrNull(listingData.createdAt),
      _sortMs:
        paidMs ||
        timestampMs(order.completedAt) ||
        timestampMs(listingData.createdAt) ||
        0,
    };
  });

  allAccounts.sort((a, b) => b._sortMs - a._sortMs);

  const counts = buildSoldAccountCounts(allAccounts);
  const activeFilter = normalizeSoldAccountFilter(
    filters.filter ?? filters.stage ?? filters.status
  );
  const search = String(filters.search || '').trim().toLowerCase();

  let result = allAccounts.filter((account) => accountMatchesFilter(account, activeFilter));
  if (search) {
    result = result.filter((account) => accountMatchesSearch(account, search));
  }

  const sumSale = (list) => list.reduce((sum, account) => sum + account.saleAmount, 0);

  return {
    success: true,
    accounts: result.map(({ _sortMs, ...account }) => account),
    count: allAccounts.length,
    total: result.length,
    totalValue: sumSale(result),
    allTotalValue: sumSale(allAccounts),
    counts,
    activeFilter,
    search,
    filters: SOLD_ACCOUNT_FILTERS,
    platformFeePercent: feePercent,
  };
}

/**
 * Full order detail for the admin "Open order" action. Admin-only routes call
 * this after their own authentication; it is the only Sold Accounts path that
 * includes submitted credentials (and only when the caller opens the order).
 */
async function getOrderById(orderId) {
  if (!orderId) return null;
  const snap = await adminDb.collection('orders').doc(String(orderId)).get();
  if (!snap.exists) return null;
  const raw = snap.data() || {};
  const [feePercent, { profiles, contacts }] = await Promise.all([
    getPlatformFeePercent(),
    loadUserDirectory([raw.buyerId, raw.sellerId].filter(Boolean)),
  ]);
  return stripInternal(
    decorateOrder(snap.id, raw, { feePercent, profiles, contacts, nowMs: Date.now() })
  );
}

function relativeTime(date) {
  const diff = Date.now() - new Date(date).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function buildOverviewAnalytics({
  orders,
  usersSnap,
  now,
  startOfWindowMs,
  platformFeePercent,
}) {
  const CHART_DAYS = 30;
  const dayKey = (date) => {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  };
  const dayLabel = (date) =>
    date.toLocaleDateString('en-KE', { day: '2-digit', month: 'short' });

  const nowMs = now.getTime();
  const revenueSeries = [];
  const registrationSeries = [];
  const revenueBuckets = new Map();
  const registrationBuckets = new Map();

  for (let i = CHART_DAYS - 1; i >= 0; i--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(day);
    const label = dayLabel(day);
    const revenueBucket = { date: key, label, value: 0 };
    revenueSeries.push(revenueBucket);
    revenueBuckets.set(key, revenueBucket);
    const registrationBucket = { date: key, label, value: 0 };
    registrationSeries.push(registrationBucket);
    registrationBuckets.set(key, registrationBucket);
  }

  orders.forEach((order) => {
    if (order.status !== 'completed') return;
    const completedMs = order._completedMs;
    if (!completedMs || completedMs < startOfWindowMs || completedMs > nowMs) return;
    const bucket = revenueBuckets.get(dayKey(new Date(completedMs)));
    if (bucket) bucket.value += order.amount;
  });

  usersSnap.docs.forEach((doc) => {
    const data = doc.data() || {};
    const registeredMs = timestampMs(data.createdAt);
    if (!registeredMs || registeredMs < startOfWindowMs || registeredMs > nowMs) return;
    const bucket = registrationBuckets.get(dayKey(new Date(registeredMs)));
    if (bucket) bucket.value += 1;
  });

  const statusCounts = buildStatusCounts(orders);
  const statusBreakdown = ORDER_STATUSES.map((status) => ({
    status,
    label: statusLabel(status),
    count: statusCounts[status] || 0,
  }));

  const sellerSales = new Map();
  orders.forEach((order) => {
    if (order.status !== 'completed') return;
    const name =
      order.sellerUsername ||
      order.sellerDisplayName ||
      order.sellerName ||
      order.sellerId ||
      'Unknown seller';
    const key = order.sellerId || name;
    const entry = sellerSales.get(key) || { name, orders: 0, revenue: 0 };
    if (!entry.name || entry.name === 'Unknown seller') entry.name = name;
    entry.orders += 1;
    entry.revenue += order.amount;
    sellerSales.set(key, entry);
  });
  const topSellers = Array.from(sellerSales.values())
    .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)
    .slice(0, 5);

  return {
    analytics: {
      days: CHART_DAYS,
      revenueSeries,
      registrationSeries,
      statusBreakdown,
      topSellers,
    },
    statusCounts,
  };
}

async function buildOverviewActivity(orders, pendingSellerUids) {
  const activity = [];
  const recentOrders = orders
    .slice()
    .sort((a, b) => b._updatedMs - a._updatedMs)
    .slice(0, 15);

  recentOrders.forEach((order) => {
    const time = order.updatedAt || order.createdAt || new Date().toISOString();
    const shortId = order.shortId;
    let event = null;
    if (order.status === 'disputed') {
      event = { type: 'dispute', message: `Dispute raised on Order #${shortId}`, time, icon: 'alert' };
    } else if (order.status === 'completed') {
      event = { type: 'completed', message: `Order #${shortId} completed`, time, icon: 'check' };
    } else if (order.status === 'awaiting_seller_delivery' && order.paymentStatus === 'paid') {
      event = {
        type: 'paid',
        message: `Order #${shortId} paid — KES ${order.amount.toLocaleString('en-KE')}`,
        time,
        icon: 'payment',
      };
    } else if (order.status === 'credentials_submitted') {
      event = {
        type: 'credentials',
        message: `@${order.sellerUsername || 'seller'} shared the login details for Order #${shortId}`,
        time,
        icon: 'credentials',
      };
    } else if (order.status === 'pending_payment') {
      event = { type: 'created', message: `Order #${shortId} created`, time, icon: 'create' };
    }
    if (event) activity.push(event);
  });

  for (const uid of pendingSellerUids.slice(0, 10)) {
    const [userSnap, application] = await Promise.all([
      adminDb.doc(`users/${uid}`).get(),
      getSellerApplication(uid),
    ]);
    const userData = userSnap.exists ? userSnap.data() : {};
    const time =
      isoDateOrNull(application?.submittedAt) ||
      isoDateOrNull(userData.createdAt) ||
      new Date().toISOString();
    activity.push({
      type: 'seller_application',
      message: `New seller application from @${
        userData.username ||
        userData.displayName ||
        application?.desiredSellerName ||
        application?.displayName ||
        'unknown'
      }`,
      time,
      icon: 'user-plus',
    });
  }

  activity.sort((a, b) => new Date(b.time) - new Date(a.time));
  return activity.slice(0, 15).map((item) => ({
    type: item.type,
    message: item.message,
    icon: item.icon,
    time: item.time,
    relativeTime: relativeTime(item.time),
  }));
}

/**
 * Overview stats shared by both dashboards. Every figure is derived from the
 * same orders/payouts/settings data as getOrders() and getPayouts().
 */
async function getOverviewStats() {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
  const endOfYesterday = new Date(startOfToday.getTime() - 1);
  const startOfWindowMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 29
  ).getTime();

  const [{ orders, feePercent }, listingsSnap, usersSnap, pendingSellerUids] =
    await Promise.all([
      loadAllOrders(),
      adminDb.collection('listings').get(),
      adminDb.collection('users').get(),
      getPendingSellerUids(),
    ]);

  const completedOrders = orders.filter((order) => order.status === 'completed');
  const totalRevenue = completedOrders.reduce((sum, order) => sum + order.amount, 0);
  const platformFeesEarned = completedOrders.reduce((sum, order) => sum + order.fee, 0);

  let revenueToday = 0;
  let revenueYesterday = 0;
  let platformFeesToday = 0;
  let platformFeesYesterday = 0;
  completedOrders.forEach((order) => {
    const createdAt = order._createdMs;
    if (createdAt >= startOfToday.getTime()) {
      revenueToday += order.amount;
      platformFeesToday += order.fee;
    } else if (
      createdAt >= startOfYesterday.getTime() &&
      createdAt <= endOfYesterday.getTime()
    ) {
      revenueYesterday += order.amount;
      platformFeesYesterday += order.fee;
    }
  });

  let ordersCompletedToday = 0;
  let ordersCompletedYesterday = 0;
  completedOrders.forEach((order) => {
    const completedAt = order._completedMs;
    if (completedAt >= startOfToday.getTime()) {
      ordersCompletedToday += 1;
    } else if (
      completedAt >= startOfYesterday.getTime() &&
      completedAt <= endOfYesterday.getTime()
    ) {
      ordersCompletedYesterday += 1;
    }
  });

  const ordersToday = orders.filter(
    (order) => order._createdMs >= startOfToday.getTime()
  ).length;

  const revenueTrend =
    revenueYesterday > 0
      ? Math.round(((revenueToday - revenueYesterday) / revenueYesterday) * 100)
      : revenueToday > 0
        ? 100
        : 0;
  const feesTrend =
    platformFeesYesterday > 0
      ? Math.round(
          ((platformFeesToday - platformFeesYesterday) / platformFeesYesterday) * 100
        )
      : platformFeesToday > 0
        ? 100
        : 0;
  const ordersTrend =
    ordersCompletedYesterday > 0
      ? Math.round(
          ((ordersCompletedToday - ordersCompletedYesterday) / ordersCompletedYesterday) * 100
        )
      : ordersCompletedToday > 0
        ? 100
        : 0;

  const pendingPayouts = buildPayouts(orders);
  const pendingPayoutsValue = pendingPayouts.reduce(
    (sum, payout) => sum + payout.payoutAmount,
    0
  );
  const pendingPayoutsFees = pendingPayouts.reduce(
    (sum, payout) => sum + payout.platformFee,
    0
  );

  // Orders where the seller tapped "Handover done" and the buyer's 30-minute
  // check window is still open. Shown at the top of the Overview tab on both
  // dashboards, most urgent first.
  const needsAttention = orders
    .filter((order) => order.needsAttention && order.handoverProgress)
    .sort(
      (a, b) =>
        (a.handoverProgress.verificationRemainingMs || 0) -
        (b.handoverProgress.verificationRemainingMs || 0)
    )
    .map((order) => ({
      id: order.id,
      shortId: order.shortId,
      listingTitle: order.listingTitle,
      amount: order.amount,
      status: order.status,
      statusLabel: order.statusLabel,
      buyerId: order.buyerId,
      buyerName: order.buyerName,
      buyerUsername: order.buyerUsername,
      buyerPhone: order.buyerPhone,
      buyerEmail: order.buyerEmail,
      sellerId: order.sellerId,
      sellerName: order.sellerName,
      sellerUsername: order.sellerUsername,
      sellerPhone: order.sellerPhone,
      sellerEmail: order.sellerEmail,
      handoverStage: order.handoverStage,
      handoverStageLabel: order.handoverStageLabel,
      handoverStages: order.handoverStages,
      handoverProgress: order.handoverProgress,
      verificationStartedAt: order.verificationStartedAt,
      verificationDeadline: order.verificationDeadline,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
    }));

  const activeListings = listingsSnap.docs.filter(
    (doc) => (doc.data() || {}).status === 'active'
  ).length;
  const soldListings = listingsSnap.docs.filter(
    (doc) => (doc.data() || {}).status === 'sold'
  );
  const suspendedSellers = usersSnap.docs.filter(
    (doc) => (doc.data() || {}).suspended === true
  ).length;

  const { analytics, statusCounts } = buildOverviewAnalytics({
    orders,
    usersSnap,
    now,
    startOfWindowMs,
    platformFeePercent: feePercent,
  });
  const activity = await buildOverviewActivity(orders, pendingSellerUids);

  const kpis = {
    totalRevenue,
    revenueTrend,
    platformFeesEarned,
    feesTrend,
    ordersToday,
    ordersTrend,
    pendingApprovals: pendingSellerUids.length,
    approvalsTrend: 0,
    completedOrdersCount: completedOrders.length,
    totalOrders: orders.length,
    pendingPayoutsCount: pendingPayouts.length,
    pendingPayoutsValue,
  };

  return {
    success: true,
    platformFeePercent: feePercent,
    kpis,
    // Same aliases the old marketplace /overview endpoint exposed.
    stats: {
      activeListings,
      pendingApprovals: pendingSellerUids.length,
      ordersToday,
      revenueToday,
    },
    ordersSummary: {
      total: orders.length,
      byStatus: statusCounts,
      completedCount: completedOrders.length,
    },
    payouts: {
      count: pendingPayouts.length,
      totalPending: pendingPayoutsValue,
      totalFees: pendingPayoutsFees,
    },
    activity,
    analytics,
    needsAttention,
    needsAttentionCount: needsAttention.length,
    platformHealth: {
      activeListings,
      totalUsers: usersSnap.size,
      suspendedSellers,
      soldAccounts: soldListings.length,
    },
  };
}

module.exports = {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  canonicalOrderStatus,
  statusLabel,
  timestampMs,
  getPlatformFeePercent,
  calculateFee,
  getPendingSellerUids,
  getSellerApplication,
  getOrders,
  getPayouts,
  getSoldAccounts,
  getOrderById,
  getOverviewStats,
};
