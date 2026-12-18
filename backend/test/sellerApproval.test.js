// Run with: node --test test/  (from the backend directory)
// Pure tests only: no Firebase, Resend, network or clock dependency.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { approveSellerApplication } = require('../src/services/sellerApproval');
const {
  WELCOME_SUBJECT,
  CONGRATULATIONS,
  HOW_IT_WORKS_STEPS,
  SELLER_RULES,
  FIRST_PAYOUT_COPY,
  WHATSAPP_URL,
  feeRule,
} = require('../src/utils/sellerApprovalCopy');
const { platformFee, sellerPayout } = require('../src/utils/payouts');

function makeDeps() {
  const calls = [];
  return {
    calls,
    uid: 'sellerUid123',
    userRef: { update: async (data) => { calls.push(['user.update', data]); } },
    applicationRef: { update: async (data) => { calls.push(['application.update', data]); } },
    sendWelcome: async (payload) => { calls.push(['email', payload]); return { status: 'sent' }; },
    serverTimestamp: () => 'SERVER_TIME',
  };
}

test('approval persists both documents before sending the welcome email', async () => {
  const deps = makeDeps();
  const result = await approveSellerApplication({
    ...deps,
    adminUid: 'adminUid',
    sellerName: 'Jane',
  });

  assert.deepEqual(result, { uid: 'sellerUid123' });
  assert.deepEqual(deps.calls.map(([name]) => name), ['user.update', 'application.update', 'email']);
  assert.equal(deps.calls[0][1].sellerApproved, true);
  assert.equal(deps.calls[0][1].role, 'seller');
  assert.equal(deps.calls[0][1].sellerApprovedBy, 'adminUid');
  assert.equal(deps.calls[1][1].status, 'approved');
  assert.deepEqual(deps.calls[2][1], { uid: 'sellerUid123', sellerName: 'Jane' });
});

test('a failed user write prevents the welcome email', async () => {
  const deps = makeDeps();
  deps.userRef.update = async () => {
    deps.calls.push(['user.update', null]);
    throw new Error('write denied');
  };

  await assert.rejects(() => approveSellerApplication(deps), /write denied/);
  assert.equal(deps.calls.some(([name]) => name === 'email'), false);
  assert.equal(deps.calls.some(([name]) => name === 'application.update'), false);
});

test('a failed application write also prevents the welcome email', async () => {
  const deps = makeDeps();
  deps.applicationRef.update = async () => {
    deps.calls.push(['application.update', null]);
    throw new Error('application write denied');
  };

  await assert.rejects(() => approveSellerApplication(deps), /application write denied/);
  assert.equal(deps.calls.some(([name]) => name === 'email'), false);
});

test('invalid seller ids are rejected before any write or email', async () => {
  const deps = makeDeps();
  await assert.rejects(
    () => approveSellerApplication({ ...deps, uid: '../../evil' }),
    (err) => err.code === 'INVALID_SELLER_ID'
  );
  assert.equal(deps.calls.length, 0);
});

test('welcome copy has the requested subject, sections and seller rules', () => {
  assert.equal(WELCOME_SUBJECT, "You're approved as an eHub Market Seller!");
  assert.equal(
    CONGRATULATIONS,
    'Your seller account has been approved. You can now list eFootball accounts on eHub Market.'
  );
  assert.deepEqual(HOW_IT_WORKS_STEPS.map((step) => step.title), [
    'Post listing',
    'Buyer pays',
    'You receive order',
    'Share the login within 5 hours',
    'Tap "Handover done"',
  ]);
  const stepsCopy = HOW_IT_WORKS_STEPS.map((step) => step.body).join(' ');
  assert.match(stepsCopy, /WhatsApp/);
  assert.match(stepsCopy, /verification code/);
  assert.match(stepsCopy, /30 minutes/);
  assert.equal(SELLER_RULES.length, 5);
  assert.match(SELLER_RULES.join(' '), /5 hours of payment confirmation/);
  assert.match(SELLER_RULES.join(' '), /3 warnings/);
  assert.match(SELLER_RULES.join(' '), /actually own and can deliver/);
  assert.match(SELLER_RULES.join(' '), /unlink/i);
  assert.match(SELLER_RULES.join(' '), /No fake listings/);
  assert.match(FIRST_PAYOUT_COPY, /M-Pesa number registered on your account within 24 hours/);
  assert.equal(WHATSAPP_URL, 'https://wa.me/254713079528');
  const copy = [
    WELCOME_SUBJECT,
    CONGRATULATIONS,
    FIRST_PAYOUT_COPY,
    ...SELLER_RULES,
    ...HOW_IT_WORKS_STEPS.flatMap((s) => [s.title, s.body]),
  ].join(' ');
  assert.doesNotMatch(copy, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(copy, /Submit Account Details|Show Password/i);
});

test('fee copy follows the supplied platform fee percentage instead of a hardcoded rate', () => {
  assert.match(feeRule(0), /no platform fee/i);
  assert.match(feeRule(5), /5% deducted from your payout/);
  assert.equal(platformFee(2000, 5), 100);
  assert.equal(sellerPayout(2000, 5), 1900);
  assert.equal(platformFee(2000, 0), 0);

  const holidayCopy = `${WELCOME_SUBJECT} ${CONGRATULATIONS} ${SELLER_RULES.join(' ')} ${feeRule(0)}`;
  assert.doesNotMatch(holidayCopy, /5%/);
  assert.doesNotMatch(holidayCopy, /Paystack/i);
});
