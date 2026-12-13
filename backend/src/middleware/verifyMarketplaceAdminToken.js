const jwt = require('jsonwebtoken');
const { adminAuth, adminDb } = require('../services/firebaseAdmin');

const MARKETPLACE_ADMIN_JWT_SECRET = process.env.MARKETPLACE_ADMIN_JWT_SECRET;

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

  try {
    const decoded = jwt.verify(token, MARKETPLACE_ADMIN_JWT_SECRET, { maxAge: '12h' });
    
    if (decoded.role !== 'marketplace_admin') {
      return res.status(403).json({ success: false, error: 'Invalid token role' });
    }

    // Sessions created from a Firebase custom claim are re-checked on every
    // request so revoking the role ends the Control Centre session at once.
    if (decoded.authType === 'firebase') {
      let authUser;
      try {
        authUser = await adminAuth.getUser(decoded.adminId);
      } catch (err) {
        if (err.code === 'auth/user-not-found') {
          return res.status(401).json({ success: false, error: 'Admin not found' });
        }
        throw err;
      }

      const claims = authUser.customClaims || {};
      if (claims.marketplaceAdmin !== true && claims.role !== 'marketplace_admin') {
        return res.status(401).json({ success: false, error: 'Marketplace admin access revoked' });
      }

      const profileSnap = await adminDb
        .doc(`users/${decoded.adminId}`)
        .get()
        .catch(() => null);
      const profile = profileSnap?.exists ? profileSnap.data() : {};

      req.marketplaceAdmin = {
        adminId: decoded.adminId,
        uid: decoded.adminId,
        username: profile.username || '',
        displayName: profile.displayName || authUser.displayName || '',
        email: authUser.email || '',
        permissions: decoded.permissions || null,
      };
      return next();
    }

    const adminDoc = await adminDb.collection('marketplaceAdmins').doc(decoded.adminId).get();
    if (!adminDoc.exists) {
      return res.status(401).json({ success: false, error: 'Admin not found' });
    }

    const adminData = adminDoc.data();
    req.marketplaceAdmin = {
      adminId: decoded.adminId,
      username: adminData.username,
      displayName: adminData.displayName,
      permissions: decoded.permissions || adminData.permissions
    };
    next();
  } catch (err) {
    console.error(
      `[marketplace-admin auth] token verification failed for ${req.method} ${req.originalUrl}:`,
      err.message
    );
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, error: 'Token expired' });
    }
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({ success: false, error: 'Invalid token' });
    }
    return res.status(500).json({ success: false, error: 'Token verification failed' });
  }
}

module.exports = { verifyMarketplaceAdminToken };