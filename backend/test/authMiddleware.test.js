// Run with: npm test (from the backend directory).
// Middleware tests without Firebase: the admin SDK module is replaced in the
// require cache so verifyFirebaseToken / verifyMarketplaceAdminToken exercise
// their real code paths (checkRevoked=true, claim check, super admin, revoked
// token errors).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const firebaseAdminPath = require.resolve('../src/services/firebaseAdmin');
const verifyTokenPath = require.resolve('../src/middleware/verifyFirebaseToken');
const verifyMaPath = require.resolve('../src/middleware/verifyMarketplaceAdminToken');

const ADMIN_EMAIL = 'super@example.test';
process.env.ADMIN_EMAIL = ADMIN_EMAIL;

function freshMiddleware(adminAuth, profile = {}) {
  const calls = [];
  const fakeAdminAuth = {
    verifyIdToken: async (...args) => {
      calls.push(args);
      return adminAuth(...args);
    },
  };
  const fakeDb = {
    doc: (docPath) => ({
      get: async () => ({
        exists: docPath === 'users/uid-1' && Object.keys(profile).length > 0,
        data: () => profile,
      }),
    }),
  };
  require.cache[firebaseAdminPath] = {
    id: firebaseAdminPath,
    filename: firebaseAdminPath,
    loaded: true,
    exports: { adminAuth: fakeAdminAuth, adminDb: fakeDb, admin: {} },
  };
  delete require.cache[verifyTokenPath];
  delete require.cache[verifyMaPath];
  return {
    calls,
    ...require('../src/middleware/verifyFirebaseToken'),
    ...require('../src/middleware/verifyMarketplaceAdminToken'),
  };
}

function run(middleware, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve({ status: this.statusCode, body: payload, nextCalled: false });
        return this;
      },
    };
    middleware(req, res, () => resolve({ status: 200, body: null, nextCalled: true }));
  });
}

test('verifyFirebaseToken calls verifyIdToken(token, true) so revocation is immediate', async () => {
  const { verifyFirebaseToken, calls } = freshMiddleware(async () => ({
    uid: 'uid-1',
    email: 'buyer@example.test',
  }));
  const req = { headers: { authorization: 'Bearer abc.def.ghi' } };
  const result = await run(verifyFirebaseToken, req);
  assert.equal(result.nextCalled, true);
  assert.deepEqual(calls, [['abc.def.ghi', true]]);
  assert.equal(req.user.uid, 'uid-1');
  assert.equal(req.user.tokenSource, undefined);
});

test('verifyFirebaseToken rejects missing, malformed and revoked tokens', async () => {
  const { verifyFirebaseToken } = freshMiddleware(async () => {
    const err = new Error('Token has been revoked');
    err.code = 'auth/user-token-revoked';
    throw err;
  });
  assert.equal((await run(verifyFirebaseToken, { headers: {} })).status, 401);
  assert.equal(
    (await run(verifyFirebaseToken, { headers: { authorization: 'Basic xyz' } })).status,
    401
  );
  const revoked = await run(verifyFirebaseToken, {
    headers: { authorization: 'Bearer revoked' },
  });
  assert.equal(revoked.status, 401);
  assert.equal(revoked.nextCalled, false);
});

test('verifyFirebaseToken still checks revoked=true on every valid token', async () => {
  const { verifyFirebaseToken, calls } = freshMiddleware(async () => ({ uid: 'u2' }));
  await run(verifyFirebaseToken, { headers: { authorization: 'Bearer token-2' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], true);
});

test('verifyMarketplaceAdminToken allows marketplaceAdmin claim and attaches actor', async () => {
  const { verifyMarketplaceAdminToken, calls } = freshMiddleware(
    async () => ({
      uid: 'uid-1',
      email: 'ma@example.test',
      marketplaceAdmin: true,
      name: 'Market Admin',
    }),
    { username: 'marketadmin', displayName: 'Market Admin' }
  );
  const req = { headers: { Authorization: 'Bearer ma-token' } };
  const result = await run(verifyMarketplaceAdminToken, req);
  assert.equal(result.nextCalled, true);
  assert.deepEqual(calls, [['ma-token', true]]);
  assert.equal(req.marketplaceAdmin.uid, 'uid-1');
  assert.equal(req.marketplaceAdmin.adminId, 'uid-1');
  assert.equal(req.marketplaceAdmin.email, 'ma@example.test');
  assert.equal(req.marketplaceAdmin.isSuperAdmin, false);
});

test('verifyMarketplaceAdminToken allows super admin email without the claim', async () => {
  const { verifyMarketplaceAdminToken } = freshMiddleware(async () => ({
    uid: 'super-uid',
    email: ADMIN_EMAIL,
  }));
  const req = { headers: { authorization: 'Bearer super-token' } };
  const result = await run(verifyMarketplaceAdminToken, req);
  assert.equal(result.nextCalled, true);
  assert.equal(req.marketplaceAdmin.isSuperAdmin, true);
  assert.equal(req.marketplaceAdmin.email, ADMIN_EMAIL);
});

test('verifyMarketplaceAdminToken rejects signed-in users without claim or super admin email', async () => {
  const { verifyMarketplaceAdminToken } = freshMiddleware(async () => ({
    uid: 'uid-1',
    email: 'buyer@example.test',
  }));
  const result = await run(verifyMarketplaceAdminToken, {
    headers: { authorization: 'Bearer user-token' },
  });
  assert.equal(result.status, 403);
  assert.equal(result.nextCalled, false);
  assert.match(result.body.error, /Marketplace admin access required/);
});

test('verifyMarketplaceAdminToken rejects revoked/expired/missing tokens with 401', async () => {
  const { verifyMarketplaceAdminToken } = freshMiddleware(async () => {
    const err = new Error('Token revoked');
    err.code = 'auth/user-token-revoked';
    throw err;
  });
  assert.equal(
    (await run(verifyMarketplaceAdminToken, { headers: {} })).status,
    401
  );
  assert.equal(
    (
      await run(verifyMarketplaceAdminToken, {
        headers: { authorization: 'Bearer revoked' },
      })
    ).status,
    401
  );

  const expired = freshMiddleware(async () => {
    const err = new Error('expired');
    err.code = 'auth/id-token-expired';
    throw err;
  });
  const result = await run(expired.verifyMarketplaceAdminToken, {
    headers: { authorization: 'Bearer old' },
  });
  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'Token expired');
});

test('verifyMarketplaceAdminToken fails closed when ADMIN_EMAIL is unset', async () => {
  const previous = process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_EMAIL;
  try {
    const { verifyMarketplaceAdminToken } = freshMiddleware(async () => ({
      uid: 'someone',
      email: 'someone@example.test',
    }));
    const result = await run(verifyMarketplaceAdminToken, {
      headers: { authorization: 'Bearer token' },
    });
    assert.equal(result.status, 403);
  } finally {
    process.env.ADMIN_EMAIL = previous;
  }
});

test('admin messages route uses the shared admin token middleware', () => {
  const source = require('node:fs').readFileSync(
    path.join(__dirname, '..', 'src', 'routes', 'adminMessages.routes.js'),
    'utf8'
  );
  assert.match(source, /verifyMarketplaceAdminToken/);
  assert.match(source, /router\.post\('\/', verifyMarketplaceAdminToken/);
  assert.match(source, /'admin\.messageSent'/);
  assert.match(source, /isSuperAdmin \? 'superAdmin' : 'marketplaceAdmin'/);
});

test('campaign routes are admin-only and mounted on both dashboards endpoint', () => {
  const source = require('node:fs').readFileSync(
    path.join(__dirname, '..', 'src', 'routes', 'emailCampaigns.routes.js'),
    'utf8'
  );
  const routes = source.match(/router\.(get|post)\(/g) || [];
  assert.equal(routes.length, 6);
  const guarded = source.match(/verifyMarketplaceAdminToken/g) || [];
  assert.ok(guarded.length >= 7, 'every campaign route must use verifyMarketplaceAdminToken');
  const emailRoutes = require('node:fs').readFileSync(
    path.join(__dirname, '..', 'src', 'routes', 'email.routes.js'),
    'utf8'
  );
  assert.match(emailRoutes, /router\.use\('\/campaigns', emailCampaignsRoutes\)/);
  assert.match(emailRoutes, /router\.get\('\/unsubscribe'/);
  assert.match(emailRoutes, /router\.post\('\/unsubscribe'/);
});
