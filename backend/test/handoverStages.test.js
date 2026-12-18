// Run with: npm test (from the backend directory).
// Pure tests: no Firebase or network dependency.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  ACCOUNT_LINK_TYPES,
  DISPUTE_REASON_OPTIONS,
  MAX_DISPUTE_EVIDENCE,
  normalizeAccountLinkType,
  accountLinkTypeLabel,
  requiresUnlinkAcknowledgment,
  normalizeHandoverStage,
  hasReachedStage,
  stageTimestampMs,
  isValidDisputeReason,
  disputeReasonLabel,
  buildHandoverStageUpdate,
  sanitizeEvidenceUrls,
  sanitizeSellerReplies,
} = require('../src/services/handoverStages');

test('handover stages are ordered and labelled', () => {
  assert.deepEqual(HANDOVER_STAGES, [
    'payment_confirmed',
    'seller_shared_login',
    'buyer_logged_in',
    'buyer_changed_credentials',
    'handover_done',
  ]);
  HANDOVER_STAGES.forEach((stage) => {
    assert.ok(HANDOVER_STAGE_LABELS[stage]);
  });
  assert.doesNotMatch(
    Object.values(HANDOVER_STAGE_LABELS).join(' '),
    /Show Password|Waiting for credentials/i
  );
});

test('account link types normalise aliases and non-Konami types require the unlink promise', () => {
  assert.deepEqual(
    ACCOUNT_LINK_TYPES.map((item) => item.label),
    ['Konami ID only', 'Google Play', 'Apple', 'Facebook', 'Other']
  );
  assert.equal(normalizeAccountLinkType('Konami ID only'), 'konami_id');
  assert.equal(normalizeAccountLinkType('Google Play'), 'google_play');
  assert.equal(normalizeAccountLinkType('apple'), 'apple');
  assert.equal(normalizeAccountLinkType('FB'), 'facebook');
  assert.equal(normalizeAccountLinkType('something'), '');
  assert.equal(accountLinkTypeLabel('google_play'), 'Google Play');
  assert.equal(requiresUnlinkAcknowledgment('konami_id'), false);
  assert.equal(requiresUnlinkAcknowledgment('google_play'), true);
  assert.equal(requiresUnlinkAcknowledgment('apple'), true);
  assert.equal(requiresUnlinkAcknowledgment('facebook'), true);
  assert.equal(requiresUnlinkAcknowledgment('other'), true);
  assert.equal(requiresUnlinkAcknowledgment(''), false);
});

test('dispute reasons cover the handover dropdown and legacy reasons', () => {
  assert.deepEqual(
    DISPUTE_REASON_OPTIONS.map((option) => option.value),
    ['cannot log in', 'wrong account details', 'account differs from listing', 'code not provided', 'other']
  );
  assert.equal(isValidDisputeReason('cannot log in'), true);
  assert.equal(isValidDisputeReason('code not provided'), true);
  assert.equal(isValidDisputeReason('something random'), false);
  assert.equal(isValidDisputeReason('account already changed'), true);
  assert.equal(disputeReasonLabel('cannot log in'), 'Cannot log in');
  assert.equal(MAX_DISPUTE_EVIDENCE, 3);
});

test('normalizeHandoverStage infers stages for legacy orders', () => {
  assert.equal(normalizeHandoverStage({}), '');
  assert.equal(normalizeHandoverStage({ paymentStatus: 'paid' }), 'payment_confirmed');
  assert.equal(normalizeHandoverStage({ status: 'awaiting_seller_delivery' }), 'payment_confirmed');
  assert.equal(normalizeHandoverStage({ status: 'credentials_submitted' }), 'seller_shared_login');
  assert.equal(
    normalizeHandoverStage({ status: 'credentials_submitted', verificationStartedAt: 1 }),
    'handover_done'
  );
  assert.equal(
    normalizeHandoverStage({ handoverStage: 'buyer_logged_in', status: 'credentials_submitted' }),
    'buyer_logged_in'
  );
  assert.equal(
    normalizeHandoverStage({ handoverStages: { buyer_changed_credentials: { at: 5 } } }),
    'buyer_changed_credentials'
  );
  // Explicit stage always wins over inferred status.
  assert.equal(
    normalizeHandoverStage({ handoverStage: 'buyer_logged_in', verificationStartedAt: 1 }),
    'buyer_logged_in'
  );
});

test('hasReachedStage respects stage order and timestamps', () => {
  const order = {
    handoverStage: 'buyer_logged_in',
    handoverStages: {
      seller_shared_login: { at: 100 },
      buyer_logged_in: { at: 200 },
    },
  };
  assert.equal(hasReachedStage(order, 'payment_confirmed'), true);
  assert.equal(hasReachedStage(order, 'seller_shared_login'), true);
  assert.equal(hasReachedStage(order, 'buyer_logged_in'), true);
  assert.equal(hasReachedStage(order, 'buyer_changed_credentials'), false);
  assert.equal(hasReachedStage(order, 'handover_done'), false);
  assert.equal(stageTimestampMs(order, 'seller_shared_login'), 100);
  assert.equal(stageTimestampMs(order, 'buyer_logged_in'), 200);
  assert.equal(stageTimestampMs(order, 'handover_done'), null);
});

test('buildHandoverStageUpdate never moves backwards or overwrites the first actor', () => {
  const order = {
    handoverStage: 'buyer_changed_credentials',
    handoverStages: {
      payment_confirmed: { at: 1, by: 'buyer-1', role: 'buyer' },
      seller_shared_login: { at: 2, by: 'seller-1', role: 'seller' },
      buyer_logged_in: { at: 3, by: 'buyer-1', role: 'buyer' },
      buyer_changed_credentials: { at: 4, by: 'buyer-1', role: 'buyer' },
    },
  };
  // Seller taps Handover done without buyer stage order being "complete": fine.
  const done = buildHandoverStageUpdate(order, 'handover_done', { uid: 'seller-1', role: 'seller', name: 'S' }, 5);
  assert.equal(done.handoverStage, 'handover_done');
  assert.deepEqual(done.handoverStages.handover_done, { at: 5, by: 'seller-1', role: 'seller', name: 'S' });
  assert.equal(done.handoverStages.seller_shared_login.at, 2);

  // Re-tapping an earlier stage keeps the later stage and the original entry.
  const back = buildHandoverStageUpdate(
    { handoverStage: 'handover_done', handoverStages: done.handoverStages },
    'seller_shared_login',
    { uid: 'seller-2', role: 'seller', name: 'Other' },
    9
  );
  assert.equal(back.handoverStage, 'handover_done');
  assert.equal(back.handoverStages.seller_shared_login.at, 2);
  assert.equal(back.handoverStages.seller_shared_login.by, 'seller-1');
});

test('evidence urls and seller replies are sanitised and capped', () => {
  assert.deepEqual(
    sanitizeEvidenceUrls(['https://a/1.png', 'javascript:alert(1)', ' https://a/1.png ', 'https://a/2.png', 'https://a/3.png', 'https://a/4.png']),
    ['https://a/1.png', 'https://a/2.png', 'https://a/3.png']
  );
  assert.deepEqual(sanitizeEvidenceUrls('nope'), []);
  const replies = sanitizeSellerReplies([
    null,
    { id: 'r1', message: 'Reply', evidence: ['https://a/1.png', 'ftp://x'], by: 'seller', name: 'S', at: 'T' },
  ]);
  assert.equal(replies.length, 1);
  assert.deepEqual(replies[0].evidence, ['https://a/1.png']);
  assert.equal(replies[0].message, 'Reply');
});
