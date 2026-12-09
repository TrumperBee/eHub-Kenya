const jwt = require('jsonwebtoken');
const { adminDb } = require('../services/firebaseAdmin');

const MARKETPLACE_ADMIN_JWT_SECRET = process.env.MARKETPLACE_ADMIN_JWT_SECRET;

async function verifyMarketplaceAdminToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'No token provided' });
  }

  const token = authHeader.split('Bearer ')[1];

  try {
    const decoded = jwt.verify(token, MARKETPLACE_ADMIN_JWT_SECRET, { maxAge: '12h' });
    
    if (decoded.role !== 'marketplace_admin') {
      return res.status(403).json({ success: false, error: 'Invalid token role' });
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