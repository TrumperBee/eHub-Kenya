const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { admin, adminDb, adminAuth } = require('../services/firebaseAdmin');
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const { verifyMarketplaceAdminToken } = require('../middleware/verifyMarketplaceAdminToken');
const { sellerPayout, platformFee, PLATFORM_FEE_RATE, completedAtMs } = require('../utils/payouts');
const { sendSellerApprovedEmail } = require('../services/emailService');

const MARKETPLACE_ADMIN_JWT_SECRET = process.env.MARKETPLACE_ADMIN_JWT_SECRET;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim();

function isSuperAdmin(req) {
  if (!req.user || !req.user.email) return false;
  if (!ADMIN_EMAIL) return false;
  return req.user.email === ADMIN_EMAIL;
}

function requireSuperAdmin(req, res, next) {
  if (!isSuperAdmin(req)) {
    return res.status(403).json({ success: false, error: 'Super admin access required' });
  }
  return next();
}

const DEFAULT_PERMISSIONS = {
  approveSellers: true,
  declineSellers: true,
  viewOrders: true,
  managePayouts: true,
  viewAnalytics: true
};

function generateToken(adminId, permissions) {
  return jwt.sign(
    { role: 'marketplace_admin', adminId, permissions },
    MARKETPLACE_ADMIN_JWT_SECRET,
    { expiresIn: '24h' }
  );
}

/**
 * POST /api/marketplace-admin/login
 * Marketplace admin login with username/password
 * Returns JWT token for subsequent requests
 */
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Username and password required' });
    }

    const adminsRef = adminDb.collection('marketplaceAdmins');
    const snapshot = await adminsRef.where('username', '==', username).limit(1).get();

    if (snapshot.empty) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    const adminDoc = snapshot.docs[0];
    const adminData = adminDoc.data();

    const passwordMatch = await bcrypt.compare(password, adminData.passwordHash);
    if (!passwordMatch) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    const permissions = adminData.permissions || DEFAULT_PERMISSIONS;
    const token = generateToken(adminDoc.id, permissions);

    return res.json({
      success: true,
      token,
      admin: {
        adminId: adminDoc.id,
        username: adminData.username,
        displayName: adminData.displayName,
        permissions
      }
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/marketplace-admin/setup
 * Super admin only - creates a new marketplace admin account
 * Used once to create the partner's account
 */
router.post('/setup', verifyFirebaseToken, requireSuperAdmin, async (req, res, next) => {
  try {
    const { username, password, displayName } = req.body;

    if (!username || !password || !displayName) {
      return res.status(400).json({ success: false, error: 'Username, password, and displayName required' });
    }

    if (username.length < 3 || username.length > 30) {
      return res.status(400).json({ success: false, error: 'Username must be 3-30 characters' });
    }

    if (password.length < 8) {
      return res.status(400).json({ success: false, error: 'Password must be at least 8 characters' });
    }

    const existing = await adminDb.collection('marketplaceAdmins')
      .where('username', '==', username)
      .limit(1)
      .get();

    if (!existing.empty) {
      return res.status(409).json({ success: false, error: 'Username already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const adminRef = adminDb.collection('marketplaceAdmins').doc();
    await adminRef.set({
      username,
      passwordHash,
      displayName,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      permissions: DEFAULT_PERMISSIONS
    });

    return res.json({
      success: true,
      adminId: adminRef.id,
      message: 'Marketplace admin created successfully'
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/me
 * Returns current marketplace admin profile (requires JWT)
 */
router.get('/me', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    return res.json({
      success: true,
      admin: req.marketplaceAdmin
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/marketplace-admin/change-password
 * Change password for logged-in marketplace admin
 */
router.post('/change-password', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Current and new password required' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'New password must be at least 8 characters' });
    }

    const adminRef = adminDb.collection('marketplaceAdmins').doc(req.marketplaceAdmin.adminId);
    const adminDoc = await adminRef.get();

    if (!adminDoc.exists) {
      return res.status(404).json({ success: false, error: 'Admin not found' });
    }

    const adminData = adminDoc.data();
    const passwordMatch = await bcrypt.compare(currentPassword, adminData.passwordHash);
    if (!passwordMatch) {
      return res.status(401).json({ success: false, error: 'Current password incorrect' });
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 12);
    await adminRef.update({
      passwordHash: newPasswordHash,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/sellers/pending
 * Get all pending seller applications
 */
router.get('/sellers/pending', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('users')
      .where('sellerStatus', '==', 'pending')
      .get();

    const sellers = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      // Get listings count
      const listingsSnap = await adminDb.collection('listings')
        .where('sellerId', '==', doc.id)
        .where('status', '==', 'active')
        .get();
      
      sellers.push({
        uid: doc.id,
        username: data.username || data.displayName || 'Unknown',
        displayName: data.displayName || '',
        phoneNumber: data.phoneNumber || '',
        createdAt: data.createdAt?.toDate?.() ? data.createdAt.toDate().toISOString() : data.createdAt,
        listingsCount: listingsSnap.size,
        sellerStatus: data.sellerStatus || 'pending',
      });
    }

    // Sort by creation date, newest first
    sellers.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return res.json({ success: true, sellers });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/sellers/approved
 * Get all approved sellers
 */
router.get('/sellers/approved', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('users')
      .where('sellerStatus', '==', 'approved')
      .get();

    const sellers = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      sellers.push({
        uid: doc.id,
        username: data.username || data.displayName || 'Unknown',
        displayName: data.displayName || '',
        phoneNumber: data.phoneNumber || '',
        completedSalesCount: data.completedSalesCount || 0,
        sellerStatus: data.sellerStatus || 'approved',
        suspended: data.suspended || false,
      });
    }

    // Sort by sales count descending
    sellers.sort((a, b) => (b.completedSalesCount || 0) - (a.completedSalesCount || 0));

    return res.json({ success: true, sellers });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/approve
 * Approve a seller application
 */
router.patch('/sellers/:uid/approve', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const userRef = adminDb.doc(`users/${uid}`);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    const userData = userSnap.data();
    if (userData.sellerStatus === 'approved') {
      return res.status(400).json({ success: false, error: 'Seller already approved' });
    }

    // Update seller status
    await userRef.update({
      sellerStatus: 'approved',
      sellerApproved: true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Send approval email (best effort)
    try {
      const contactSnap = await adminDb.doc(`users/${uid}/private/contact`).get();
      const contact = contactSnap.exists ? contactSnap.data() : {};
      await sendSellerApprovedEmail({
        email: contact.email || userData.email,
        displayName: userData.displayName || userData.username || 'Seller',
      });
    } catch (emailErr) {
      console.error('Approval email failed:', emailErr);
    }

    return res.json({ success: true, message: 'Seller approved successfully' });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/decline
 * Decline a seller application
 */
router.patch('/sellers/:uid/decline', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const userRef = adminDb.doc(`users/${uid}`);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    await userRef.update({
      sellerStatus: 'declined',
      sellerApproved: false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // TODO: Send decline notification email

    return res.json({ success: true, message: 'Seller declined successfully' });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/suspend
 * Suspend an approved seller
 */
router.patch('/sellers/:uid/suspend', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const userRef = adminDb.doc(`users/${uid}`);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    const userData = userSnap.data();
    if (userData.sellerStatus !== 'approved') {
      return res.status(400).json({ success: false, error: 'Only approved sellers can be suspended' });
    }

    await userRef.update({
      suspended: true,
      suspendedAt: admin.firestore.FieldValue.serverTimestamp(),
      suspensionReason: 'Suspended by marketplace admin',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return res.json({ success: true, message: 'Seller suspended successfully' });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/orders
 * Get all orders with optional status filter
 */
router.get('/orders', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { status } = req.query;
    let query = adminDb.collection('orders').orderBy('createdAt', 'desc').limit(100);

    if (status && status !== 'all') {
      query = query.where('status', '==', status);
    }

    const snapshot = await query.get();
    const orders = [];

    for (const doc of snapshot.docs) {
      const data = doc.data();
      // Get buyer/seller usernames
      let buyerUsername = data.buyerUsername || '';
      let sellerUsername = data.sellerUsername || '';
      
      if (!buyerUsername && data.buyerId) {
        const buyerSnap = await adminDb.doc(`users/${data.buyerId}`).get();
        if (buyerSnap.exists) {
          buyerUsername = buyerSnap.data().username || buyerSnap.data().displayName || '';
        }
      }
      
      if (!sellerUsername && data.sellerId) {
        const sellerSnap = await adminDb.doc(`users/${data.sellerId}`).get();
        if (sellerSnap.exists) {
          sellerUsername = sellerSnap.data().username || sellerSnap.data().displayName || '';
        }
      }

      orders.push({
        id: doc.id,
        ...data,
        buyerUsername,
        sellerUsername,
        createdAt: data.createdAt?.toDate?.() ? data.createdAt.toDate().toISOString() : data.createdAt,
        completedAt: data.completedAt?.toDate?.() ? data.completedAt.toDate().toISOString() : data.completedAt,
        resolvedAt: data.resolvedAt?.toDate?.() ? data.resolvedAt.toDate().toISOString() : data.resolvedAt,
        updatedAt: data.updatedAt?.toDate?.() ? data.updatedAt.toDate().toISOString() : data.updatedAt,
      });
    }

    return res.json({ success: true, orders });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/marketplace-admin/orders/:orderId/rule-buyer
 * Rule a disputed order in favor of the buyer
 */
router.post('/orders/:orderId/rule-buyer', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const orderData = orderSnap.data();
    if (orderData.status !== 'disputed') {
      return res.status(400).json({ success: false, error: 'Order is not disputed' });
    }

    // Refund buyer, release listing
    await adminDb.runTransaction(async (transaction) => {
      // Update order
      transaction.update(orderRef, {
        status: 'completed',
        disputeStatus: 'resolved_buyer',
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
        resolvedBy: req.marketplaceAdmin.adminId,
        resolution: 'ruled_in_favour_of_buyer',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Release listing back to active
      if (orderData.listingId) {
        const listingRef = adminDb.collection('listings').doc(orderData.listingId);
        transaction.update(listingRef, {
          status: 'active',
          reservedById: admin.firestore.FieldValue.delete(),
          reservedBy: admin.firestore.FieldValue.delete(),
          reservedAt: admin.firestore.FieldValue.delete(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    });

    // TODO: Trigger buyer refund via ZetuPay

    return res.json({ success: true, message: 'Ruled in favor of buyer' });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/marketplace-admin/orders/:orderId/rule-seller
 * Rule a disputed order in favor of the seller
 */
router.post('/orders/:orderId/rule-seller', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const orderData = orderSnap.data();
    if (orderData.status !== 'disputed') {
      return res.status(400).json({ success: false, error: 'Order is not disputed' });
    }

    // Mark as completed, seller gets paid
    await adminDb.runTransaction(async (transaction) => {
      transaction.update(orderRef, {
        status: 'completed',
        disputeStatus: 'resolved_seller',
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
        resolvedBy: req.marketplaceAdmin.adminId,
        resolution: 'ruled_in_favour_of_seller',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Mark listing as sold
      if (orderData.listingId) {
        const listingRef = adminDb.collection('listings').doc(orderData.listingId);
        transaction.update(listingRef, {
          status: 'sold',
          soldAt: admin.firestore.FieldValue.serverTimestamp(),
          soldTo: orderData.buyerId,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    });

    return res.json({ success: true, message: 'Ruled in favor of seller' });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/payouts/pending
 * Get completed orders awaiting payout
 */
router.get('/payouts/pending', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('orders')
      .where('status', '==', 'completed')
      .where('sellerPaid', '!=', true)
      .orderBy('completedAt', 'asc')
      .get();

    const payouts = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      
      // Get seller contact info
      let sellerPhone = data.sellerPhone || '';
      let sellerDisplayName = data.sellerDisplayName || '';
      let sellerUsername = data.sellerUsername || '';
      
      if (data.sellerId) {
        const sellerSnap = await adminDb.doc(`users/${data.sellerId}`).get();
        if (sellerSnap.exists) {
          const sellerData = sellerSnap.data();
          sellerDisplayName = sellerData.displayName || sellerData.username || '';
          sellerUsername = sellerData.username || '';
          
          // Get phone from private contact
          const contactSnap = await adminDb.doc(`users/${data.sellerId}/private/contact`).get();
          const contact = contactSnap.exists ? contactSnap.data() : {};
          sellerPhone = contact.phoneNumber || contact.whatsappNumber || sellerData.phoneNumber || sellerData.sellerPhone || '';
        }
      }

      const amount = Number(data.amount) || 0;
      const fee = platformFee(amount);
      const payoutAmount = sellerPayout(amount);

      payouts.push({
        id: doc.id,
        listingTitle: data.listingTitle || 'Listing',
        amount,
        fee,
        payoutAmount,
        sellerPhone,
        sellerDisplayName,
        sellerUsername,
        buyerUsername: data.buyerUsername || data.buyerDisplayName || '',
        buyerDisplayName: data.buyerDisplayName || '',
        completedAt: data.completedAt?.toDate?.() ? data.completedAt.toDate().toISOString() : data.completedAt,
        resolvedAt: data.resolvedAt?.toDate?.() ? data.resolvedAt.toDate().toISOString() : data.resolvedAt,
        updatedAt: data.updatedAt?.toDate?.() ? data.updatedAt.toDate().toISOString() : data.updatedAt,
      });
    }

    return res.json({ success: true, payouts });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/marketplace-admin/payouts/:orderId/mark-paid
 * Mark a payout as paid
 */
router.post('/payouts/:orderId/mark-paid', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const orderData = orderSnap.data();
    if (orderData.status !== 'completed') {
      return res.status(400).json({ success: false, error: 'Order is not completed' });
    }
    if (orderData.sellerPaid === true) {
      return res.status(409).json({ success: false, error: 'Payout already recorded' });
    }

    await orderRef.update({
      sellerPaid: true,
      sellerPaidAt: admin.firestore.FieldValue.serverTimestamp(),
      sellerPaidBy: req.marketplaceAdmin.adminId,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // TODO: Send payout confirmation email to seller

    return res.json({ success: true, message: 'Payout marked as paid' });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/overview
 * Get overview statistics
 */
router.get('/overview', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [
      activeListingsSnap,
      pendingApprovalsSnap,
      ordersTodaySnap,
      completedOrdersSnap,
    ] = await Promise.all([
      adminDb.collection('listings').where('status', '==', 'active').get(),
      adminDb.collection('users').where('sellerStatus', '==', 'pending').get(),
      adminDb.collection('orders').where('createdAt', '>=', admin.firestore.Timestamp.fromDate(startOfDay)).get(),
      adminDb.collection('orders').where('status', '==', 'completed').where('createdAt', '>=', admin.firestore.Timestamp.fromDate(startOfDay)).get(),
    ]);

    let revenueToday = 0;
    completedOrdersSnap.docs.forEach(doc => {
      revenueToday += Number(doc.data().amount) || 0;
    });

    return res.json({
      success: true,
      stats: {
        activeListings: activeListingsSnap.size,
        pendingApprovals: pendingApprovalsSnap.size,
        ordersToday: ordersTodaySnap.size,
        revenueToday,
      }
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/marketplace-admin/activity
 * Get recent activity (order status changes)
 */
router.get('/activity', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('orders')
      .orderBy('updatedAt', 'desc')
      .limit(20)
      .get();

    const activity = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        message: `Order ${String(doc.id).slice(0, 8).toUpperCase()} status: ${data.status}`,
        createdAt: data.updatedAt?.toDate?.() ? data.updatedAt.toDate().toISOString() : data.updatedAt,
      };
    });

    return res.json({ success: true, activity });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;