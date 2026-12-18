// Run with: npm test (from the backend directory).
// Pure tests: no Firebase or network dependency.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeSoldAccountFilter,
  isSoldAccountOrder,
  deriveSoldAccountStage,
  isCredentialsSubmitted,
  soldAccountWaitInfo,
  accountMatchesFilter,
  accountMatchesSearch,
  buildSoldAccountCounts,
} = require('../src/services/soldAccountHelpers');

const HOUR = 60 * 60 * 1000;

test('normalizeSoldAccountFilter maps filters and legacy aliases', () => {
  assert.equal(normalizeSoldAccountFilter('all'), 'all');
  assert.equal(normalizeSoldAccountFilter(''), 'all');
  assert.equal(normalizeSoldAccountFilter('waiting_delivery'), 'waiting_delivery');
  assert.equal(normalizeSoldAccountFilter('awaiting_seller_delivery'), 'waiting_delivery');
  assert.equal(normalizeSoldAccountFilter('waiting'), 'waiting_delivery');
  assert.equal(normalizeSoldAccountFilter('verifying'), 'verifying');
  assert.equal(normalizeSoldAccountFilter('credentials_submitted'), 'verifying');
  assert.equal(normalizeSoldAccountFilter('completed'), 'completed');
  assert.equal(normalizeSoldAccountFilter('disputed'), 'disputed');
  assert.equal(normalizeSoldAccountFilter('something-else'), 'all');
});

test('isSoldAccountOrder selects paid lifecycle stages and legacy paid docs, never refunded', () => {
  assert.equal(isSoldAccountOrder({}, 'awaiting_seller_delivery'), true);
  assert.equal(isSoldAccountOrder({}, 'credentials_submitted'), true);
  assert.equal(isSoldAccountOrder({}, 'completed'), true);
  assert.equal(isSoldAccountOrder({}, 'disputed'), true);
  assert.equal(isSoldAccountOrder({ paymentStatus: 'paid' }, 'awaiting_seller_delivery'), true);
  assert.equal(isSoldAccountOrder({}, 'pending_payment'), false);
  assert.equal(isSoldAccountOrder({ paymentStatus: 'pending' }, 'pending_payment'), false);
  // A legacy document with only paymentStatus/paidAt still counts.
  assert.equal(isSoldAccountOrder({ paymentStatus: 'paid' }, ''), true);
  assert.equal(isSoldAccountOrder({ paidAt: { seconds: 1 } }, ''), true);
  // Refunds and closed orders are never sold accounts, even with stale paid fields.
  assert.equal(isSoldAccountOrder({ paymentStatus: 'paid', paidAt: 1 }, 'refunded'), false);
  assert.equal(isSoldAccountOrder({ paymentStatus: 'paid' }, 'cancelled'), false);
  assert.equal(isSoldAccountOrder({ paymentStatus: 'paid' }, 'expired'), false);
  assert.equal(isSoldAccountOrder({ paymentStatus: 'paid' }, 'payment_failed'), false);
});

test('deriveSoldAccountStage follows the order lifecycle', () => {
  assert.equal(deriveSoldAccountStage('awaiting_seller_delivery', {}), 'waiting_delivery');
  assert.equal(deriveSoldAccountStage('credentials_submitted', {}), 'credentials_submitted');
  assert.equal(
    deriveSoldAccountStage('credentials_submitted', { verificationStartedAt: 123 }),
    'verifying'
  );
  assert.equal(
    deriveSoldAccountStage('credentials_submitted', { handoverStage: 'handover_done' }),
    'verifying'
  );
  assert.equal(
    deriveSoldAccountStage('credentials_submitted', { handoverStages: { handover_done: { at: 1 } } }),
    'verifying'
  );
  assert.equal(deriveSoldAccountStage('completed', {}), 'completed');
  assert.equal(deriveSoldAccountStage('disputed', {}), 'disputed');
  assert.equal(deriveSoldAccountStage('', {}), 'completed');
});

test('isCredentialsSubmitted is a yes/no indicator with no credential values', () => {
  assert.equal(isCredentialsSubmitted('awaiting_seller_delivery', {}), false);
  assert.equal(isCredentialsSubmitted('credentials_submitted', {}), true);
  assert.equal(isCredentialsSubmitted('completed', {}), true);
  assert.equal(isCredentialsSubmitted('disputed', {}), false);
  assert.equal(isCredentialsSubmitted('disputed', { verificationStartedAt: 123 }), true);
  assert.equal(isCredentialsSubmitted('disputed', { delivery: { accountEmail: 'x' } }), true);
});

test('soldAccountWaitInfo warns orange over 5h and red over 24h without credentials', () => {
  const now = 100 * HOUR;
  const base = { nowMs: now, waitingForCredentials: true };

  assert.deepEqual(soldAccountWaitInfo({ ...base, paidAtMs: now - 4 * HOUR }), {
    hoursSincePayment: 4,
    warning: '',
  });
  assert.equal(soldAccountWaitInfo({ ...base, paidAtMs: now - 5 * HOUR }).warning, '');
  assert.equal(soldAccountWaitInfo({ ...base, paidAtMs: now - 5 * HOUR - 1 }).warning, 'orange');
  assert.equal(soldAccountWaitInfo({ ...base, paidAtMs: now - 24 * HOUR }).warning, 'orange');
  assert.equal(soldAccountWaitInfo({ ...base, paidAtMs: now - 24 * HOUR - 1 }).warning, 'red');
});

test('soldAccountWaitInfo never warns once credentials are submitted or paidAt is missing', () => {
  const now = 100 * HOUR;
  const result = soldAccountWaitInfo({
    paidAtMs: now - 48 * HOUR,
    nowMs: now,
    waitingForCredentials: false,
  });
  assert.equal(result.warning, '');
  assert.equal(result.hoursSincePayment, 48);
  assert.deepEqual(soldAccountWaitInfo({ nowMs: now, waitingForCredentials: true }), {
    hoursSincePayment: null,
    warning: '',
  });
});

test('accountMatchesFilter groups submitted and verifying under verifying', () => {
  assert.equal(accountMatchesFilter({ stage: 'credentials_submitted' }, 'verifying'), true);
  assert.equal(accountMatchesFilter({ stage: 'verifying' }, 'verifying'), true);
  assert.equal(accountMatchesFilter({ stage: 'waiting_delivery' }, 'verifying'), false);
  assert.equal(accountMatchesFilter({ stage: 'waiting_delivery' }, 'waiting_delivery'), true);
  assert.equal(accountMatchesFilter({ stage: 'disputed' }, 'disputed'), true);
  assert.equal(accountMatchesFilter({ stage: 'disputed' }, 'all'), true);
});

test('accountMatchesSearch matches listing title, buyer username and seller username', () => {
  const account = {
    title: 'Legendary Squad',
    buyerUsername: 'buyer_jane',
    buyerName: 'Jane Buyer',
    sellerUsername: 'seller_joe',
    sellerName: 'Joe Seller',
    orderId: 'order_abc123',
    shortId: 'ORDER_AB',
    listingId: 'listing_xyz',
  };
  assert.equal(accountMatchesSearch(account, 'legendary'), true);
  assert.equal(accountMatchesSearch(account, 'BUYER_JANE'), true);
  assert.equal(accountMatchesSearch(account, 'seller_joe'), true);
  assert.equal(accountMatchesSearch(account, 'missing'), false);
  assert.equal(accountMatchesSearch(account, '   '), true);
});

test('buildSoldAccountCounts counts each filter bucket', () => {
  const counts = buildSoldAccountCounts([
    { stage: 'waiting_delivery' },
    { stage: 'credentials_submitted' },
    { stage: 'verifying' },
    { stage: 'completed' },
    { stage: 'disputed' },
    { stage: 'completed' },
  ]);
  assert.deepEqual(counts, {
    all: 6,
    waiting_delivery: 1,
    verifying: 2,
    completed: 2,
    disputed: 1,
  });
});
