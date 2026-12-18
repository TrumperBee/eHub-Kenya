// Run with: npm test (from the backend directory).
// Pure tests: no Firebase or network dependency.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_MESSAGE_LENGTH,
  FROM_NAME,
  RATE_LIMIT_MAX,
  validateBody,
  normalizeRecipientRole,
  resolveRecipientRole,
  normalizeOrderId,
  normalizeUid,
  shortOrderId,
  shortPreview,
  evaluateRateLimit,
  buildAdminMessageRecord,
  buildSupportNotification,
} = require('../src/services/adminMessagingHelpers');

const HOUR = 60 * 60 * 1000;

test('sender name is always eHub Market Support and body max is 500', () => {
  assert.equal(FROM_NAME, 'eHub Market Support');
  assert.equal(MAX_MESSAGE_LENGTH, 500);
  assert.equal(RATE_LIMIT_MAX, 20);
});

test('validateBody trims, normalises newlines and enforces required/500 limit', () => {
  assert.equal(validateBody('  Hello\r\nthere  ').body, 'Hello\nthere');
  assert.equal(validateBody('   ').ok, false);
  assert.equal(validateBody(null).ok, false);
  assert.equal(validateBody(123).ok, false);
  assert.equal(validateBody('a'.repeat(500)).ok, true);
  const tooLong = validateBody('a'.repeat(501));
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.error, /500/);
  assert.equal(validateBody(`hello\u0007 world`).body, 'hello world');
});

test('normalizeRecipientRole accepts buyer/seller only', () => {
  assert.equal(normalizeRecipientRole('Buyer'), 'buyer');
  assert.equal(normalizeRecipientRole(' seller '), 'seller');
  assert.equal(normalizeRecipientRole('admin'), '');
  assert.equal(normalizeRecipientRole(null), '');
});

test('resolveRecipientRole validates order participation and requested role', () => {
  const order = { buyerId: 'buyer-1', sellerId: 'seller-1' };
  assert.deepEqual(resolveRecipientRole({ order, toUid: 'buyer-1' }), {
    ok: true,
    role: 'buyer',
  });
  assert.deepEqual(resolveRecipientRole({ order, toUid: 'seller-1' }), {
    ok: true,
    role: 'seller',
  });
  assert.deepEqual(
    resolveRecipientRole({ order, toUid: 'buyer-1', requestedRole: 'buyer' }),
    { ok: true, role: 'buyer' }
  );
  assert.equal(
    resolveRecipientRole({ order, toUid: 'buyer-1', requestedRole: 'seller' }).ok,
    false
  );
  assert.equal(
    resolveRecipientRole({ order, toUid: 'someone-else', requestedRole: 'buyer' }).ok,
    false
  );
  assert.deepEqual(resolveRecipientRole({ toUid: 'user-1', requestedRole: 'seller' }), {
    ok: true,
    role: 'seller',
  });
  // No order and no explicit role falls back to buyer.
  assert.deepEqual(resolveRecipientRole({ toUid: 'user-1' }), {
    ok: true,
    role: 'buyer',
  });
  assert.equal(resolveRecipientRole({ toUid: 'user-1', requestedRole: 'other' }).ok, false);
});

test('normalizeOrderId and normalizeUid reject path traversal or junk', () => {
  assert.deepEqual(normalizeOrderId(''), { ok: true, orderId: '' });
  assert.deepEqual(normalizeOrderId('  abc123  '), { ok: true, orderId: 'abc123' });
  assert.equal(normalizeOrderId('../orders/x').ok, false);
  assert.equal(normalizeOrderId('a/b').ok, false);
  assert.equal(normalizeOrderId(123).ok, false);
  assert.equal(normalizeUid('uid_123-ok'), 'uid_123-ok');
  assert.equal(normalizeUid('../users/x'), '');
  assert.equal(normalizeUid(''), '');
});

test('shortOrderId and shortPreview behave safely', () => {
  assert.equal(shortOrderId('abcdefghijkl'), 'ABCDEFGH');
  assert.equal(shortOrderId(''), '');
  assert.equal(shortPreview('short', 20), 'short');
  const preview = shortPreview('a'.repeat(300), 180);
  assert.equal(preview.length, 180);
  assert.ok(preview.endsWith('...'));
});

test('evaluateRateLimit allows 20 messages per admin per hour then blocks', () => {
  const start = 1_700_000_000_000;
  let state = evaluateRateLimit({ windowStartMs: null, count: 0, nowMs: start });
  assert.equal(state.allowed, true);
  assert.equal(state.count, 1);
  assert.equal(state.windowStartMs, start);

  for (let i = 2; i <= 20; i += 1) {
    state = evaluateRateLimit({
      windowStartMs: state.windowStartMs,
      count: state.count,
      nowMs: start + i * 1000,
    });
    assert.equal(state.allowed, true);
    assert.equal(state.count, i);
  }
  assert.equal(state.remaining, 0);

  const blocked = evaluateRateLimit({
    windowStartMs: state.windowStartMs,
    count: state.count,
    nowMs: start + 21 * 1000,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.count, 20);
  assert.ok(blocked.retryAfterMs > 0 && blocked.retryAfterMs <= HOUR);

  // After the hour window elapses the admin gets a fresh allowance.
  const next = evaluateRateLimit({
    windowStartMs: state.windowStartMs,
    count: state.count,
    nowMs: start + HOUR,
  });
  assert.equal(next.allowed, true);
  assert.equal(next.count, 1);
  assert.equal(next.windowStartMs, start + HOUR);
});

test('income/clock rollback resets the window instead of locking the admin out', () => {
  const now = 1_700_000_000_000;
  const result = evaluateRateLimit({
    windowStartMs: now + HOUR,
    count: 20,
    nowMs: now,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.count, 1);
});

test('buildAdminMessageRecord stores required shape from eHub Market Support', () => {
  const record = buildAdminMessageRecord({
    toUid: 'buyer-1',
    fromRole: 'marketplaceAdmin',
    body: 'Please confirm you received the account.',
    orderId: 'order-123456789',
    orderShortId: 'ORDER-12',
    recipientRole: 'buyer',
    senderUid: 'admin-1',
    recipientName: 'Jane',
    orderTitle: 'Gold squad',
  });
  assert.equal(record.toUid, 'buyer-1');
  assert.equal(record.fromRole, 'marketplaceAdmin');
  assert.equal(record.fromName, 'eHub Market Support');
  assert.equal(record.orderId, 'order-123456789');
  assert.equal(record.body, 'Please confirm you received the account.');
  assert.equal(record.readAt, null);
  assert.equal(record.senderUid, 'admin-1');
  assert.notEqual(record.fromName, 'admin-1');
  // No order reference is stored as null, not an empty string.
  assert.equal(buildAdminMessageRecord({ toUid: 'u', fromRole: 'superAdmin', body: 'x' }).orderId, null);
});

test('buildSupportNotification points to the order or Inbox', () => {
  const withOrder = buildSupportNotification({
    messageId: 'm1',
    toUid: 'u1',
    orderId: 'order-123',
    orderShortId: 'ORDER-12',
    body: 'Hello there',
  });
  assert.equal(withOrder.userId, 'u1');
  assert.equal(withOrder.title, 'New message from eHub Market Support');
  assert.equal(withOrder.type, 'support');
  assert.equal(withOrder.orderId, 'order-123');
  assert.equal(withOrder.link, '/orders/order-123');
  assert.equal(withOrder.read, false);
  assert.equal(withOrder.adminMessageId, 'm1');

  const general = buildSupportNotification({ messageId: 'm2', toUid: 'u1', body: 'Hi' });
  assert.equal(general.orderId, null);
  assert.equal(general.link, '/inbox');
});
