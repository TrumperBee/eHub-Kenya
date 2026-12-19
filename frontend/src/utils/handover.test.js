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
  HANDOVER_LOGIN_ALERT_MS,
  HANDOVER_LOGIN_OVERDUE_MS,
  VERIFICATION_WINDOW_MS,
  handoverProgressOf,
  formatElapsedSince,
  formatRemainingTime,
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

test('progress thresholds mirror the backend: 1h orange, 5h red, 10-min reminder', () => {
  assert.equal(HANDOVER_LOGIN_ALERT_MS, 60 * 60 * 1000);
  assert.equal(HANDOVER_LOGIN_OVERDUE_MS, 5 * 60 * 60 * 1000);
  assert.equal(VERIFICATION_WINDOW_MS, 30 * 60 * 1000);
});

test('progress exposes 5 stages with completion times and urgency from payment', () => {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const NOW = 1_800_000_000_000;
  const paidOrder = (ageMs, extra = {}) => ({
    status: 'awaiting_seller_delivery',
    paidAt: { toMillis: () => NOW - ageMs },
    handoverStages: {
      payment_confirmed: { at: { toMillis: () => NOW - ageMs }, role: 'system' },
    },
    ...extra,
  });

  const progress = handoverProgressOf(paidOrder(2 * HOUR), NOW);
  assert.deepEqual(
    progress.stages.map((stage) => stage.stage),
    HANDOVER_STAGES
  );
  assert.equal(progress.stages[0].reached, true);
  assert.equal(progress.stages[0].atMs, NOW - 2 * HOUR);
  assert.equal(progress.stages[1].reached, false);
  assert.equal(progress.elapsedMs, 2 * HOUR);
  assert.equal(progress.hoursSincePayment, 2);

  assert.equal(handoverProgressOf(paidOrder(59 * MINUTE), NOW).urgency, 'none');
  assert.equal(handoverProgressOf(paidOrder(HOUR), NOW).urgency, 'orange');
  assert.equal(handoverProgressOf(paidOrder(5 * HOUR - 1), NOW).urgency, 'orange');
  assert.equal(handoverProgressOf(paidOrder(5 * HOUR), NOW).urgency, 'red');
  assert.equal(handoverProgressOf(paidOrder(9 * HOUR), NOW).urgency, 'red');

  const shared = handoverProgressOf(
    paidOrder(6 * HOUR, {
      status: 'credentials_submitted',
      handoverStages: {
        payment_confirmed: { at: { toMillis: () => NOW - 6 * HOUR } },
        seller_shared_login: { at: { toMillis: () => NOW - 4 * HOUR }, role: 'seller' },
      },
    }),
    NOW
  );
  assert.equal(shared.awaitingLoginShare, false);
  assert.equal(shared.urgency, 'none');
  assert.equal(shared.stages[1].atMs, NOW - 4 * HOUR);
});

test('Sold Accounts shape (orderStatus with status sold) resolves stages and urgency', () => {
  const HOUR = 60 * 60 * 1000;
  const NOW = 1_800_000_000_000;
  const account = {
    status: 'sold',
    orderStatus: 'awaiting_seller_delivery',
    paidAt: new Date(NOW - 2 * HOUR).toISOString(),
    handoverStages: {
      payment_confirmed: { at: new Date(NOW - 2 * HOUR).toISOString() },
    },
  };
  const progress = handoverProgressOf(account, NOW);
  assert.equal(progress.stage, 'payment_confirmed');
  assert.equal(progress.urgency, 'orange');
  assert.equal(progress.stages[0].reached, true);
  assert.equal(progress.elapsedMs, 2 * HOUR);
});

test('needs attention only while handover_done has an open, undisputed window', () => {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const NOW = 1_800_000_000_000;
  const doneOrder = (ageMs, extra = {}) => {
    const startedAt = NOW - ageMs;
    return {
      status: 'credentials_submitted',
      handoverStage: 'handover_done',
      paidAt: { toMillis: () => NOW - 2 * HOUR },
      verificationStartedAt: { toMillis: () => startedAt },
      verificationDeadline: { toMillis: () => startedAt + VERIFICATION_WINDOW_MS },
      handoverStages: {
        payment_confirmed: { at: { toMillis: () => NOW - 2 * HOUR } },
        seller_shared_login: { at: { toMillis: () => NOW - 90 * MINUTE } },
        handover_done: { at: { toMillis: () => startedAt } },
      },
      ...extra,
    };
  };
  assert.equal(handoverProgressOf(doneOrder(5 * MINUTE), NOW).needsAttention, true);
  assert.equal(handoverProgressOf(doneOrder(5 * MINUTE), NOW).verificationRemainingMs, 25 * MINUTE);
  assert.equal(handoverProgressOf(doneOrder(31 * MINUTE), NOW).needsAttention, false);
  assert.equal(handoverProgressOf(doneOrder(5 * MINUTE, { status: 'disputed' }), NOW).needsAttention, false);
  assert.equal(handoverProgressOf(doneOrder(5 * MINUTE, { status: 'completed' }), NOW).needsAttention, false);
});

test('elapsed and remaining-time formatters are compact and safe', () => {
  assert.equal(formatElapsedSince(0), 'just now');
  assert.equal(formatElapsedSince(45 * 60 * 1000), '45m');
  assert.equal(formatElapsedSince(85 * 60 * 1000), '1h 25m');
  assert.equal(formatElapsedSince(26 * 60 * 60 * 1000), '1d 2h');
  assert.equal(formatRemainingTime(18 * 60 * 1000 + 20 * 1000), '18m 20s');
  assert.equal(formatRemainingTime(60 * 1000), '1m');
  assert.equal(formatRemainingTime(-5), '0s');
});
