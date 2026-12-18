import test from 'node:test';
import assert from 'node:assert/strict';
import { buyerGuide, sellerGuide, payoutLabelFor, GUIDE_TONES } from './orderGuide.js';

test('buyer: pending payment tells buyer to pay via M-Pesa', () => {
  const g = buyerGuide({ status: 'pending_payment' });
  assert.equal(g.title, 'PAYMENT PENDING');
  assert.equal(g.whatHappened, 'Your order has been created, but payment has not been completed.');
  assert.equal(g.next, 'Complete your payment through M-Pesa to continue.');
  assert.equal(g.whoActs, 'You');
  assert.equal(g.ctaLabel, 'Continue to Pay');
});

test('buyer: paid-but-unadvanced doc never shows PAYMENT PENDING', () => {
  const g = buyerGuide({ status: 'pending_payment', paymentStatus: 'paid' });
  assert.notEqual(g.title, 'PAYMENT PENDING');
  assert.equal(g.title, 'WAITING FOR LOGIN DETAILS');
  assert.match(g.paymentConfirmedBadge, /PAYMENT CONFIRMED/);
});

test('buyer: payment confirmed holds funds and points to WhatsApp handover', () => {
  const g = buyerGuide({ status: 'awaiting_seller_delivery' });
  assert.equal(g.title, 'WAITING FOR LOGIN DETAILS');
  assert.match(g.paymentConfirmedBadge, /PAYMENT CONFIRMED/);
  assert.match(g.whatHappened, /held securely in escrow/);
  assert.match(g.whatHappened, /WhatsApp/);
  assert.match(g.next, /seller to share the login details/);
  assert.equal(g.whoActs, 'Seller');
  assert.equal(g.ctaLabel, 'Chat with Seller on WhatsApp');
});

test('buyer: login shared shows optional login/changed-credentials actions', () => {
  const g = buyerGuide({ status: 'credentials_submitted' });
  assert.equal(g.title, 'LOGIN DETAILS SHARED');
  assert.match(g.whatHappened, /change the email and password/);
  assert.match(g.next, /Konami/);
  assert.equal(g.whoActs, 'You');
  assert.equal(g.ctaLabel, 'I can log in');
});

test('buyer: handover done starts the 30-minute check guidance', () => {
  const g = buyerGuide({ status: 'credentials_submitted', handoverStage: 'handover_done' });
  assert.equal(g.title, 'CHECK THE ACCOUNT NOW');
  assert.match(g.whatHappened, /30 minutes/);
  assert.match(g.next, /Confirm, all good/);
  assert.match(g.next, /Report a problem/);
});

test('buyer: dispute puts payment on hold and mentions evidence', () => {
  const g = buyerGuide({ status: 'disputed' });
  assert.equal(g.title, 'DISPUTE UNDER REVIEW');
  assert.match(g.whatHappened, /screenshots/);
  assert.match(g.next, /on hold/);
  assert.equal(g.whoActs, 'eHub support');
});

test('buyer: completed suggests leaving a review', () => {
  const g = buyerGuide({ status: 'completed' });
  assert.equal(g.title, 'ORDER COMPLETED');
  assert.match(g.next, /Leave a review/);
});

test('buyer: refunded is accurate about processing, not instant credit', () => {
  const g = buyerGuide({ status: 'refunded' });
  assert.match(g.next, /being processed/);
  assert.doesNotMatch(g.next, /refunded already|money sent/i);
});

test('seller: buyer paid requires sharing the login details', () => {
  const g = sellerGuide({ status: 'awaiting_seller_delivery' });
  assert.equal(g.title, 'PAYMENT RECEIVED');
  assert.equal(g.statusLabel, 'SHARE THE LOGIN DETAILS');
  assert.match(g.whatHappened, /held securely in escrow/);
  assert.match(g.next, /WhatsApp/);
  assert.match(g.next, /Konami/);
  assert.match(g.next, /5 hours/);
  assert.equal(g.whoActs, 'You');
  assert.equal(g.ctaLabel, 'Chat with Buyer on WhatsApp');
});

test('seller: login shared waits for the buyer and tells seller to finish', () => {
  const g = sellerGuide({ status: 'credentials_submitted' });
  assert.equal(g.title, 'LOGIN DETAILS SHARED');
  assert.equal(g.statusLabel, 'WAITING FOR BUYER');
  assert.match(g.next, /Handover done/);
  assert.equal(g.whoActs, 'Buyer');
});

test('seller: handover done explains the 30-minute window and payout queue', () => {
  const g = sellerGuide({ status: 'credentials_submitted', handoverStage: 'handover_done' });
  assert.equal(g.title, 'HANDOVER DONE — BUYER CHECKING');
  assert.match(g.whatHappened, /30 minutes/);
  assert.match(g.next, /payout is queued/i);
});

test('seller: dispute holds payout, never claims money was sent', () => {
  const g = sellerGuide({ status: 'disputed' });
  assert.equal(g.title, 'PAYMENT ON HOLD — ADMIN REVIEW');
  assert.equal(g.statusLabel, 'DISPUTE OPEN');
  assert.match(g.whatHappened, /frozen in escrow/);
  assert.match(g.next, /Reply on this order page/);
  assert.doesNotMatch(g.next, /money.*sent|payout.*paid/i);
});

test('seller: completed reports the actual payout status', () => {
  const g = sellerGuide({ status: 'completed', escrowStatus: 'released' });
  assert.equal(g.title, 'SALE COMPLETE');
  assert.equal(g.statusLabel, 'SALE COMPLETE');
  assert.match(g.next, /Payout status: Released — payout pending/);
  assert.match(g.next, /only marked released once admin confirms/);
});

test('payout label never claims money already left the platform', () => {
  assert.equal(payoutLabelFor({ status: 'completed', escrowStatus: 'released' }), 'Released — payout pending');
  assert.equal(payoutLabelFor({ status: 'refunded' }), 'Refunded');
  assert.equal(payoutLabelFor({ status: 'awaiting_seller_delivery', escrowStatus: 'held' }), 'Held');
  assert.equal(payoutLabelFor({}), 'Pending');
});

test('guides contain no emojis and no legacy credential wording', () => {
  const statuses = [
    'pending_payment',
    'payment_confirmed',
    'awaiting_seller_delivery',
    'in_transfer',
    'credentials_submitted',
    'disputed',
    'completed',
    'refunded',
    'cancelled',
    'expired',
  ];
  for (const s of statuses) {
    for (const guide of [buyerGuide({ status: s }), sellerGuide({ status: s })]) {
      const copy = Object.values(guide).filter((v) => typeof v === 'string').join(' ');
      assert.ok(guide.title, `guide missing title for ${s}`);
      assert.ok(Object.values(GUIDE_TONES).includes(guide.tone), `tone missing for ${s}`);
      assert.doesNotMatch(copy, /\p{Extended_Pictographic}/u, `emoji found for ${s}: ${copy}`);
      assert.doesNotMatch(copy, /Show Password|Waiting for credentials|Submit Account Details|Account Details Submitted|Account Details Received/i);
    }
  }
});
