import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  ACCOUNT_LINK_TYPES,
  DISPUTE_REASON_OPTIONS,
  MAX_DISPUTE_EVIDENCE,
  normalizeAccountLinkType,
  accountLinkTypeLabel,
  requiresUnlinkAcknowledgment,
  disputeReasonLabel,
  normalizeHandoverStage,
  hasReachedStage,
  hasHandoverDone,
  stageTimestampMs,
} from './handover.js';

test('handover stages are ordered with labels and no old wording', () => {
  assert.deepEqual(HANDOVER_STAGES, [
    'payment_confirmed',
    'seller_shared_login',
    'buyer_logged_in',
    'buyer_changed_credentials',
    'handover_done',
  ]);
  HANDOVER_STAGES.forEach((stage) => assert.ok(HANDOVER_STAGE_LABELS[stage]));
  assert.doesNotMatch(
    Object.values(HANDOVER_STAGE_LABELS).join(' '),
    /Show Password|Waiting for credentials|Credentials submitted/i
  );
});

test('account link types and unlink promise mirror the backend', () => {
  assert.deepEqual(
    ACCOUNT_LINK_TYPES.map((t) => t.label),
    ['Konami ID only', 'Google Play', 'Apple', 'Facebook', 'Other']
  );
  assert.equal(normalizeAccountLinkType('Konami ID only'), 'konami_id');
  assert.equal(normalizeAccountLinkType('Google Play'), 'google_play');
  assert.equal(accountLinkTypeLabel('apple'), 'Apple');
  assert.equal(requiresUnlinkAcknowledgment('konami_id'), false);
  assert.equal(requiresUnlinkAcknowledgment('google_play'), true);
  assert.equal(requiresUnlinkAcknowledgment('facebook'), true);
  assert.equal(normalizeAccountLinkType('nonsense'), '');
});

test('dispute reasons cover the required dropdown options', () => {
  assert.deepEqual(
    DISPUTE_REASON_OPTIONS.map((r) => r.value),
    ['cannot log in', 'wrong account details', 'account differs from listing', 'code not provided', 'other']
  );
  assert.equal(MAX_DISPUTE_EVIDENCE, 3);
  assert.equal(disputeReasonLabel('cannot log in'), 'Cannot log in');
  assert.equal(disputeReasonLabel('code not provided'), 'Code not provided');
  assert.equal(disputeReasonLabel('legacy reason'), 'legacy reason');
});

test('stage normalisation and legacy inference match the backend', () => {
  assert.equal(normalizeHandoverStage({ paymentStatus: 'paid' }), 'payment_confirmed');
  assert.equal(normalizeHandoverStage({ status: 'credentials_submitted' }), 'seller_shared_login');
  assert.equal(
    normalizeHandoverStage({ status: 'credentials_submitted', verificationStartedAt: 1 }),
    'handover_done'
  );
  assert.equal(
    normalizeHandoverStage({ handoverStage: 'buyer_logged_in', status: 'credentials_submitted' }),
    'buyer_logged_in'
  );
  assert.equal(hasReachedStage({ handoverStage: 'buyer_changed_credentials' }, 'buyer_logged_in'), true);
  assert.equal(hasReachedStage({ handoverStage: 'buyer_logged_in' }, 'handover_done'), false);
  assert.equal(hasHandoverDone({ handoverStage: 'handover_done' }), true);
  assert.equal(hasHandoverDone({ handoverStage: 'seller_shared_login' }), false);
  assert.equal(stageTimestampMs({ handoverStages: { buyer_logged_in: { at: 123 } } }, 'buyer_logged_in'), 123);
  assert.equal(stageTimestampMs({ paidAt: { toMillis: () => 500 } }, 'payment_confirmed'), 500);
});
