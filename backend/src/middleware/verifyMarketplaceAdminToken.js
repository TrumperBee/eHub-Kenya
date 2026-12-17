const { adminAuth, adminDb } = require('../services/firebaseAdmin');

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim();

/**
 * Marketplace Control Centre authentication.
 *
 * The portal signs in with a normal eHub Market Firebase account. Access is
 * granted exclusively through the `marketplaceAdmin` custom claim, which the
 * super admin sets from the Command Centre. The super admin identity itself is
 * also allowed in so Victor can use the same dashboard.
 *
 * checkRevoked=true makes every request re-check the token against Firebase, so
 * revoking the claim (or calling revokeRefreshTokens) ends the session on the
 * very next call instead of waiting for the token to expire.
 */
async function verifyMarketplaceAdminToken(req, res, next) {
  // Header names are case-insensitive in HTTP, but header values are not.
  // Accept any casing of the Bearer scheme so clients sending "bearer" are
  // not rejected with a misleading 401.
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader) {
    console.error(
      `[marketplace-admin auth] missing authorization header for ${req.method} ${req.originalUrl}`
    );
    return res.status(401).json({ success: false, error: 'No token provided' });
  }

  const [scheme, token] = String(authHeader).trim().split(/\s+/);
  if (!/^Bearer$/i.test(scheme || '') || !token) {
    console.error(
      `[marketplace-admin auth] unsupported authorization format for ${req.method} ${req.originalUrl}`
    );
    return res.status(401).json({ success: false, error: 'No token provided' });
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token, true);
  } catch (err) {
    console.error(
      `[marketplace-admin auth] token verification failed for ${req.method} ${req.originalUrl}:`,
      err.code || err.message
    );
    if (err.code === 'auth/id-token-expired') {
      return res.status(401).json({ success: false, error: 'Token expired' });
    }
    return res.status(401).json({ success: false, error: 'Invalid or expired token' });
  }

  const isSuperAdmin = Boolean(ADMIN_EMAIL) && decoded.email === ADMIN_EMAIL;
  if (decoded.marketplaceAdmin !== true && !isSuperAdmin) {
    return res.status(403).json({
      success: false,
      error: 'Marketplace admin access required',
    });
  }

  // Profile details are only used for display/audit. A missing profile document
  // must never lock out an admin whose claim is valid.
  const profileSnap = await adminDb
    .doc(`users/${decoded.uid}`)
    .get()
    .catch(() => null);
  const profile = profileSnap?.exists ? profileSnap.data() : {};

  req.marketplaceAdmin = {
    adminId: decoded.uid,
    uid: decoded.uid,
    username: profile.username || '',
    displayName: profile.displayName || decoded.name || '',
    email: decoded.email || '',
    isSuperAdmin,
  };

  return next();
}

module.exports = { verifyMarketplaceAdminToken };
