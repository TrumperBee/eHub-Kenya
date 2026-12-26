// Tests for the scheduled handover loops (auto-complete, buyer reminders,
// escrow auto-release) against an in-memory Firestore fake. No network, no
// credentials: firebaseAdmin and pushService are swapped in the require cache
// before the services are loaded.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const SERVER_TIMESTAMP = { __sentinel: 'serverTimestamp' };
const DELETE_FIELD = { __sentinel: 'delete' };
const increment = (value) => ({ __sentinel: 'increment', value });

function applyPatch(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (value && value.__sentinel === 'delete') {
      delete target[key];
    } else if (value && value.__sentinel === 'increment') {
      target[key] = (Number(target[key]) || 0) + value.value;
    } else if (value && value.__sentinel === 'serverTimestamp') {
      target[key] = new Date('2026-12-22T12:00:00.000Z').toISOString();
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      target[key] = { ...(target[key] || {}), ...applyPatch({}, value) };
    } else {
      target[key] = value;
    }
  }
  return target;
}

function createFake() {
  const collections = new Map();
  const pushes = [];
  let idCounter = 0;

  const bucket = (path) => {
    const name = path.join('/');
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };

  class DocRef {
    constructor(path, id) {
      this.path = path;
      this.id = id;
      this.ref = this;
    }
    get parent() {
      return new CollectionRef(this.path.slice(0, -1));
    }
    collection(name) {
      return new CollectionRef([...this.path, this.id, name]);
    }
    async get() {
      const data = bucket(this.path).get(this.id);
      return {
        id: this.id,
        ref: this,
        exists: data !== undefined,
        data: () => (data === undefined ? undefined : data),
      };
    }
    async update(patch) {
      const b = bucket(this.path);
      const existing = b.get(this.id);
      if (!existing) throw new Error(`No document to update: ${this.path.join('/')}/${this.id}`);
      applyPatch(existing, patch);
      return { id: this.id };
    }
    async set(data) {
      bucket(this.path).set(this.id, { ...data });
      return { id: this.id };
    }
  }

  class Query {
    constructor(path, filters = [], max = Infinity) {
      this.path = path;
      this.filters = filters;
      this.max = max;
    }
    where(field, op, value) {
      return new Query(this.path, [...this.filters, { field, op, value }], this.max);
    }
    limit(n) {
      return new Query(this.path, this.filters, n);
    }
    async get() {
      const entries = [...bucket(this.path).entries()].filter(([, data]) =>
        this.filters.every(({ field, op, value }) => {
          if (op === '==') return data[field] === value;
          if (op === 'in') return Array.isArray(value) && value.includes(data[field]);
          if (op === 'array-contains') return Array.isArray(data[field]) && data[field].includes(value);
          throw new Error(`Unsupported fake query operator: ${op}`);
        })
      );
      const docs = entries.slice(0, this.max).map(([id, data]) => ({
        id,
        ref: new DocRef(this.path, id),
        exists: true,
        data: () => data,
      }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    }
    async add(data) {
      const id = `auto-${++idCounter}`;
      bucket(this.path).set(id, { ...data });
      return { id };
    }
  }

  class CollectionRef extends Query {
    constructor(path) {
      super(path, [], Infinity);
    }
    doc(id) {
      return new DocRef(this.path, id || `auto-${++idCounter}`);
    }
  }

  const adminDb = {
    collection: (name) => new CollectionRef([name]),
    runTransaction: async (fn) => {
      // Firestore transaction writes are applied synchronously in the queue
      // and fail the transaction if the document does not exist. The fake
      // applies them synchronously so production code that does not await
      // individual tx.update() calls behaves identically here.
      const tx = {
        get: (ref) => ref.get(),
        update: (ref, patch) => {
          const b = bucket(ref.path);
          const existing = b.get(ref.id);
          if (!existing) throw new Error(`No document to update: ${ref.path.join('/')}/${ref.id}`);
          applyPatch(existing, patch);
        },
        set: (ref, data) => {
          bucket(ref.path).set(ref.id, { ...data });
        },
      };
      return fn(tx);
    },
  };

  const admin = {
    firestore: {
      FieldValue: {
        serverTimestamp: () => SERVER_TIMESTAMP,
        increment: (value) => increment(value),
        delete: () => DELETE_FIELD,
      },
      Timestamp: {
        fromMillis: (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) }),
      },
    },
  };

  return {
    adminDb,
    admin,
    pushes,
    reset() {
      collections.clear();
      pushes.length = 0;
      idCounter = 0;
    },
    seed(collectionPath, id, data) {
      bucket(collectionPath.split('/')).set(id, { ...data });
    },
    get(collectionPath, id) {
      return bucket(collectionPath.split('/')).get(id);
    },
    all(collectionPath) {
      return [...bucket(collectionPath.split('/')).entries()].map(([id, data]) => ({ id, ...data }));
    },
  };
}

const fake = createFake();

// Stub firebaseAdmin + pushService before requiring the modules under test.
const firebaseAdminPath = require.resolve('../src/services/firebaseAdmin');
const pushServicePath = require.resolve('../src/services/pushService');
require.cache[firebaseAdminPath] = {
  id: firebaseAdminPath,
  filename: firebaseAdminPath,
  loaded: true,
  exports: { adminDb: fake.adminDb, admin: fake.admin },
};
require.cache[pushServicePath] = {
  id: pushServicePath,
  filename: pushServicePath,
  loaded: true,
  exports: {
    sendPushToUser: async (uid, payload) => {
      fake.pushes.push({ uid, ...payload });
    },
  },
};

const {
  autoCompleteExpiredVerificationOrders,
  sendBuyerWindowReminders,
  expirePendingPaymentOrders,
} = require('../src/services/orderAutoComplete');
const { runMaturedReleasePass, escrowAutoReleaseDecision } = require('../src/services/escrowAutoRelease');

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);
const MIN = 60 * 1000;

function order(overrides = {}) {
  return {
    status: 'credentials_submitted',
    escrowStatus: 'held',
    paymentStatus: 'paid',
    buyerId: 'buyer-1',
    sellerId: 'seller-1',
    listingId: 'listing-1',
    listingTitle: 'Legendary Squad',
    payoutStatus: 'pending',
    ...overrides,
  };
}

test('autoCompleteExpiredVerificationOrders completes only expired, undisputed windows', async () => {
  fake.reset();
  fake.seed('orders', 'expired', order({ verificationStartedAt: NOW - 31 * MIN }));
  fake.seed('orders', 'active', order({ verificationStartedAt: NOW - 10 * MIN }));
  fake.seed('orders', 'disputed', order({
    verificationStartedAt: NOW - 31 * MIN,
    disputeStatus: 'open',
  }));
  fake.seed('orders', 'disputed-status', order({
    status: 'disputed',
    verificationStartedAt: NOW - 31 * MIN,
  }));
  fake.seed('listings', 'listing-1', { status: 'reserved', reservedById: 'buyer-1', reservedAt: 'x' });
  fake.seed('users', 'seller-1', { completedSalesCount: 4, totalSales: 4 });

  const result = await autoCompleteExpiredVerificationOrders({ nowMs: NOW });

  // The status='disputed' order is not returned by the status-in query; the
  // three credentials_submitted orders are scanned.
  assert.deepEqual(result, { scanned: 3, completed: 1, failed: 0 });

  const done = fake.get('orders', 'expired');
  assert.equal(done.status, 'completed');
  assert.equal(done.escrowStatus, 'released');
  assert.equal(done.payoutStatus, 'payout_pending_admin_manual');
  assert.equal(done.autoCompletedBy, 'system-verification-window');

  const listing = fake.get('listings', 'listing-1');
  assert.equal(listing.status, 'sold');
  assert.equal(listing.reservedById, undefined);

  const seller = fake.get('users', 'seller-1');
  assert.equal(seller.completedSalesCount, 5);
  assert.equal(seller.totalSales, 5);

  // Still-active window and both disputed orders are left untouched.
  assert.equal(fake.get('orders', 'active').status, 'credentials_submitted');
  assert.equal(fake.get('orders', 'disputed').status, 'credentials_submitted');
  assert.equal(fake.get('orders', 'disputed-status').status, 'disputed');

  // Buyer + seller were each notified in-app (root + subcollection) and by push.
  const rootNotifs = fake.all('notifications');
  assert.equal(rootNotifs.length, 2);
  assert.deepEqual(rootNotifs.map((n) => n.userId).sort(), ['buyer-1', 'seller-1']);
  assert.equal(fake.all('users/buyer-1/notifications').length, 1);
  assert.equal(fake.all('users/seller-1/notifications').length, 1);
  assert.equal(fake.pushes.length, 2);
  assert.deepEqual(fake.pushes.map((p) => p.uid).sort(), ['buyer-1', 'seller-1']);
});

test('short check window: order auto-completes at the exact 30-minute boundary', async () => {
  fake.reset();
  // A short fake window: Handover done 30 minutes ago, deadline is NOW.
  const started = NOW - 30 * MIN;
  fake.seed('orders', 'boundary', order({
    verificationStartedAt: started,
    verificationDeadline: started + 30 * MIN,
  }));
  fake.seed('orders', 'one-ms-short', order({
    verificationStartedAt: NOW - 30 * MIN + 1,
  }));
  fake.seed('listings', 'listing-1', { status: 'reserved', reservedById: 'buyer-1' });
  fake.seed('users', 'seller-1', { completedSalesCount: 0, totalSales: 0 });

  const result = await autoCompleteExpiredVerificationOrders({ nowMs: NOW });
  assert.deepEqual(result, { scanned: 2, completed: 1, failed: 0 });
  assert.equal(fake.get('orders', 'boundary').status, 'completed');
  assert.equal(fake.get('orders', 'one-ms-short').status, 'credentials_submitted');
});

test('a dispute opened before auto-complete cancels completion', async () => {
  fake.reset();
  fake.seed('orders', 'open-dispute', order({
    verificationStartedAt: NOW - 45 * MIN,
    disputeStatus: 'open',
  }));
  fake.seed('orders', 'under-review', order({
    verificationStartedAt: NOW - 45 * MIN,
    disputeStatus: 'under_review',
  }));

  const result = await autoCompleteExpiredVerificationOrders({ nowMs: NOW });
  assert.equal(result.completed, 0);
  assert.equal(fake.get('orders', 'open-dispute').status, 'credentials_submitted');
  assert.equal(fake.get('orders', 'under-review').status, 'credentials_submitted');
  assert.equal(fake.pushes.length, 0);
});

test('sendBuyerWindowReminders reminds once 10 minutes into the window', async () => {
  fake.reset();
  fake.seed('orders', 'due', order({ verificationStartedAt: NOW - 11 * MIN }));
  fake.seed('orders', 'too-early', order({ verificationStartedAt: NOW - 5 * MIN }));
  fake.seed('orders', 'already-sent', order({
    verificationStartedAt: NOW - 15 * MIN,
    buyerWindowReminderSentAt: 'already',
  }));
  fake.seed('orders', 'disputed', order({
    verificationStartedAt: NOW - 11 * MIN,
    disputeStatus: 'open',
  }));

  const first = await sendBuyerWindowReminders({ nowMs: NOW });
  assert.deepEqual(first, { scanned: 4, reminded: 1, skipped: 3, failed: 0 });
  assert.ok(fake.get('orders', 'due').buyerWindowReminderSentAt);
  assert.equal(fake.get('orders', 'too-early').buyerWindowReminderSentAt, undefined);
  assert.equal(fake.get('orders', 'disputed').buyerWindowReminderSentAt, undefined);
  assert.equal(fake.all('notifications').length, 1);
  assert.equal(fake.all('notifications')[0].userId, 'buyer-1');
  assert.equal(fake.pushes.length, 1);

  // Idempotent: a second pass sends nothing.
  const second = await sendBuyerWindowReminders({ nowMs: NOW });
  assert.equal(second.reminded, 0);
  assert.equal(second.skipped, 4);
  assert.equal(fake.pushes.length, 1);
});

test('expirePendingPaymentOrders releases a stale pending order and its listing', async () => {
  fake.reset();
  fake.seed('orders', 'stale', {
    status: 'pending_payment',
    buyerId: 'buyer-1',
    listingId: 'listing-1',
    listingTitle: 'Stale Order',
    createdAt: NOW - 31 * MIN,
  });
  fake.seed('orders', 'fresh', {
    status: 'pending_payment',
    buyerId: 'buyer-2',
    createdAt: NOW - 5 * MIN,
  });
  fake.seed('listings', 'listing-1', { status: 'reserved', reservedById: 'buyer-1' });

  const result = await expirePendingPaymentOrders({ nowMs: NOW });
  assert.deepEqual(result, { scanned: 2, expired: 1, failed: 0 });
  assert.equal(fake.get('orders', 'stale').status, 'expired');
  assert.equal(fake.get('orders', 'fresh').status, 'pending_payment');
  assert.equal(fake.get('listings', 'listing-1').status, 'active');
  assert.equal(fake.get('listings', 'listing-1').reservedById, undefined);
});

test('runMaturedReleasePass releases held escrow after the window, never while disputed', async () => {
  fake.reset();
  fake.seed('orders', 'mature', order({
    verificationStartedAt: NOW - 31 * MIN,
    verificationDeadline: NOW - MIN,
  }));
  fake.seed('orders', 'not-expired', order({
    verificationStartedAt: NOW - 29 * MIN,
    verificationDeadline: NOW + MIN,
  }));
  fake.seed('orders', 'disputed', order({
    verificationStartedAt: NOW - 40 * MIN,
    verificationDeadline: NOW - 10 * MIN,
  }));
  // Force a disputed order into the query set to prove the decision blocks it.
  const disputed = fake.get('orders', 'disputed');
  disputed.disputeStatus = 'under_review';
  fake.seed('listings', 'listing-1', { status: 'reserved' });
  fake.seed('users', 'seller-1', { completedSalesCount: 1, totalSales: 1 });

  // Pin Date.now() to NOW for the worker's internal clock.
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    const first = await runMaturedReleasePass();
    assert.equal(first.scanned, 3);
    assert.deepEqual(first.released, [{ orderId: 'mature', reason: 'auto_released' }]);

    const mature = fake.get('orders', 'mature');
    assert.equal(mature.status, 'completed');
    assert.equal(mature.escrowStatus, 'released');
    assert.equal(mature.payoutStatus, 'payout_pending_admin_manual');
    assert.equal(mature.autoReleasedBy, 'system-worker');
    assert.equal(fake.get('listings', 'listing-1').status, 'sold');
    assert.equal(fake.get('users', 'seller-1').completedSalesCount, 2);

    assert.equal(fake.get('orders', 'not-expired').status, 'credentials_submitted');
    assert.equal(fake.get('orders', 'not-expired').escrowStatus, 'held');
    assert.equal(fake.get('orders', 'disputed').status, 'credentials_submitted');

    // Idempotent: the released order is no longer held, so it drops out of the
    // next pass and cannot be double-released.
    const second = await runMaturedReleasePass();
    assert.equal(second.scanned, 2);
    assert.deepEqual(second.released, []);
    assert.equal(fake.get('users', 'seller-1').completedSalesCount, 2);
  } finally {
    Date.now = realNow;
  }
});

test('escrowAutoReleaseDecision blocks open disputes and already released escrow', () => {
  const base = {
    status: 'credentials_submitted',
    escrowStatus: 'held',
    verificationStartedAt: NOW - 31 * MIN,
  };
  assert.equal(escrowAutoReleaseDecision(base, NOW).eligible, true);
  assert.equal(escrowAutoReleaseDecision({ ...base, disputeStatus: 'open' }, NOW).reason, 'disputed');
  assert.equal(escrowAutoReleaseDecision({ ...base, escrowStatus: 'released' }, NOW).reason, 'already_released');
  assert.equal(
    escrowAutoReleaseDecision({ ...base, status: 'awaiting_seller_delivery' }, NOW).reason,
    'not_credentials_submitted'
  );
  assert.equal(escrowAutoReleaseDecision({ ...base, verificationStartedAt: undefined }, NOW).reason, 'not_started');
});
