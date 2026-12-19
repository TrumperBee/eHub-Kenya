"use strict";

// eHub Kenya — shared admin handover progress view tests (backend).
//
// Pure module: no Firebase, no clock, no network. The fixed reference instant
// keeps every assertion independent of the real date.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  HANDOVER_LOGIN_ALERT_MS,
  HANDOVER_LOGIN_OVERDUE_MS,
  BUYER_WINDOW_REMINDER_AFTER_MS,
  VERIFICATION_WINDOW_MS,
  handoverProgress,
  buyerWindowReminderDue,
} = require('../src/services/handoverProgress');
const { HANDOVER_STAGES } = require('../src/services/handoverStages');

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

test('thresholds are 1h orange, 5h red and a 10-minute buyer reminder', () => {
  assert.equal(HANDOVER_LOGIN_ALERT_MS, HOUR);
  assert.equal(HANDOVER_LOGIN_OVERDUE_MS, 5 * HOUR);
  assert.equal(BUYER_WINDOW_REMINDER_AFTER_MS, 10 * MINUTE);
  assert.equal(VERIFICATION_WINDOW_MS, 30 * MINUTE);
});

test('progress exposes all 5 stages with completion times', () => {
  const order = paidOrder(2 * HOUR, {
    handoverStages: {
      payment_confirmed: { at: { toMillis: () => NOW - 2 * HOUR }, role: 'system' },
      seller_shared_login: { at: { toMillis: () => NOW - 90 * MINUTE }, role: 'seller', name: 'Jane' },
    },
  });
  const progress = handoverProgress(order, NOW);
  assert.deepEqual(
    progress.stages.map((stage) => stage.stage),
    HANDOVER_STAGES
  );
  assert.equal(progress.stages[0].reached, true);
  assert.equal(progress.stages[1].reached, true);
  assert.equal(progress.stages[1].atMs, NOW - 90 * MINUTE);
  assert.equal(progress.stages[1].name, 'Jane');
  assert.equal(progress.stages[2].reached, false);
  assert.equal(progress.stage, 'seller_shared_login');
  assert.equal(progress.elapsedMs, 2 * HOUR);
  assert.equal(progress.hoursSincePayment, 2);
});

test('orange after 1 hour and red after 5 hours without seller_shared_login', () => {
  assert.equal(handoverProgress(paidOrder(59 * MINUTE), NOW).urgency, 'none');
  assert.equal(handoverProgress(paidOrder(HOUR), NOW).urgency, 'orange');
  assert.equal(handoverProgress(paidOrder(5 * HOUR - 1), NOW).urgency, 'orange');
  assert.equal(handoverProgress(paidOrder(5 * HOUR), NOW).urgency, 'red');
  assert.equal(handoverProgress(paidOrder(9 * HOUR), NOW).urgency, 'red');
});

test('the urgency clock stops once the seller shares the login', () => {
  const order = paidOrder(6 * HOUR, {
    status: 'credentials_submitted',
    handoverStage: 'seller_shared_login',
    handoverStages: {
      payment_confirmed: { at: { toMillis: () => NOW - 6 * HOUR } },
      seller_shared_login: { at: { toMillis: () => NOW - 4 * HOUR }, role: 'seller' },
    },
  });
  const progress = handoverProgress(order, NOW);
  assert.equal(progress.awaitingLoginShare, false);
  assert.equal(progress.urgency, 'none');
  assert.equal(progress.hoursSincePayment, 6);
});

test('needs attention only for handover_done with an open window', () => {
  const doneOrder = (ageMs, extra = {}) => {
    const startedAt = NOW - ageMs;
    return paidOrder(2 * HOUR, {
      status: 'credentials_submitted',
      handoverStage: 'handover_done',
      verificationStartedAt: { toMillis: () => startedAt },
      verificationDeadline: { toMillis: () => startedAt + VERIFICATION_WINDOW_MS },
      handoverStages: {
        payment_confirmed: { at: { toMillis: () => NOW - 2 * HOUR } },
        seller_shared_login: { at: { toMillis: () => NOW - 90 * MINUTE } },
        handover_done: { at: { toMillis: () => startedAt } },
      },
      ...extra,
    });
  };

  assert.equal(handoverProgress(paidOrder(2 * HOUR), NOW).needsAttention, false);
  assert.equal(handoverProgress(doneOrder(5 * MINUTE), NOW).needsAttention, true);
  assert.equal(handoverProgress(doneOrder(5 * MINUTE), NOW).verificationStatus, 'active');
  assert.equal(handoverProgress(doneOrder(5 * MINUTE), NOW).verificationRemainingMs, 25 * MINUTE);
  assert.equal(handoverProgress(doneOrder(31 * MINUTE), NOW).needsAttention, false);
  assert.equal(handoverProgress(doneOrder(5 * MINUTE), NOW).verificationStatus, 'active');
  assert.equal(
    handoverProgress(doneOrder(5 * MINUTE, { status: 'disputed' }), NOW).needsAttention,
    false
  );
  assert.equal(
    handoverProgress(doneOrder(5 * MINUTE, { status: 'completed' }), NOW).needsAttention,
    false
  );
});

test('buyer reminder is due 10 minutes into the open window and only once', () => {
  const startedAt = NOW - 12 * MINUTE;
  const order = {
    status: 'credentials_submitted',
    verificationStartedAt: { toMillis: () => startedAt },
    verificationDeadline: { toMillis: () => startedAt + VERIFICATION_WINDOW_MS },
  };
  assert.equal(buyerWindowReminderDue({ ...order, verificationStartedAt: { toMillis: () => NOW - 9 * MINUTE }, verificationDeadline: { toMillis: () => NOW + 21 * MINUTE } }, NOW), false);
  assert.equal(buyerWindowReminderDue(order, NOW), true);
  assert.equal(buyerWindowReminderDue({ ...order, buyerWindowReminderSentAt: { seconds: 1 } }, NOW), false);
  assert.equal(buyerWindowReminderDue({ ...order, buyerConfirmedAt: { seconds: 1 } }, NOW), false);
  assert.equal(buyerWindowReminderDue({ ...order, status: 'disputed' }, NOW), false);
  // Window already expired: the auto-complete pass handles it instead.
  assert.equal(
    buyerWindowReminderDue(
      {
        status: 'credentials_submitted',
        verificationStartedAt: { toMillis: () => NOW - 31 * MINUTE },
        verificationDeadline: { toMillis: () => NOW - MINUTE },
      },
      NOW
    ),
    false
  );
});
