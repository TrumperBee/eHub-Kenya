const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { admin, adminDb, adminAuth } = require('../services/firebaseAdmin');
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const { verifyMarketplaceAdminToken } = require('../middleware/verifyMarketplaceAdminToken');
const {
  sendSellerApprovedEmail,
  sendSellerDeclinedEmail,
  sendMarketplacePayoutSentEmail,
  sendDisputeResolvedEmail,
  getUserEmail,
} = require('../services/emailService');
const { logAction } = require('../services/auditLog');

const MARKETPLACE_ADMIN_JWT_SECRET = process.env.MARKETPLACE_ADMIN_JWT_SECRET;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim();
const PLATFORM_FEE_DOC = 'settings/platformFee';

// Platform fee comes from settings/platformFee.feePercent (default 0). The
// super admin can update that document in the Firebase Console. During the
// current fee holiday it stays at 0 so sellers receive the full sale amount.
async function getPlatformFeePercent() {
  try {
    const ref = adminDb.doc(PLATFORM_FEE_DOC);
    const snap = await ref.get();
    if (!snap.exists) {
      // Seed the document on first read so it is editable in the Firebase
      // Console. Best effort: a failed write must never break the request.
      await ref
        .set({
          feePercent: 0,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        })
        .catch(() => {});
      return 0;
    }
    const feePercent = Number(snap.data().feePercent);
    return Number.isFinite(feePercent) && feePercent > 0 ? feePercent : 0;
  } catch (err) {
    console.error('Failed to read platform fee settings:', err.message);
    return 0;
  }
}

function calculateFee(amount, feePercent) {
  return Math.round((Number(amount) || 0) * (feePercent / 100));
}

// The dashboard uses friendly filter names that do not always match the status
// values stored by the order flow. Translate them before querying so a filter
// never silently returns nothing.
const ORDER_STATUS_FILTERS = {
  pending: 'pending_payment',
  awaiting_admin: 'disputed',
  verifying: 'awaiting_seller_delivery',
};

function toTimestampMs(value) {
  if (!value) return 0;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

// Consistent route error contract. Logs the failing endpoint plus the original
// error and stack so Render logs identify the exact query/document, while the
// client always receives parseable JSON instead of an empty 500.
function sendRouteError(req, res, err) {
  console.error(`[${req.method} ${req.originalUrl}] error:`, err.message, err.stack);
  return res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: err.message,
  });
}

// Actor details for the audit trail. Firebase-claim sessions carry the real
// uid + email, while legacy username/password sessions fall back to the
// username they signed in with.
function auditActor(req) {
  const admin = req.marketplaceAdmin || {};
  return {
    actorUid: admin.uid || admin.adminId || '',
    actorEmail: admin.email || admin.username || '',
    actorRole: 'marketplaceAdmin',
    ip: req.ip,
  };
}

function shortOrderId(orderId) {
  return String(orderId || '').slice(0, 8).toUpperCase();
}

function sellerHandle(userData = {}, fallbackUid = '') {
  return userData.username || userData.displayName || fallbackUid || 'unknown seller';
}

async function getPrivateContact(uid) {
  if (!uid) return {};
  try {
    const snap = await adminDb.doc(`users/${uid}/private/contact`).get();
    return snap.exists ? snap.data() : {};
  } catch (err) {
    console.error(`[getPrivateContact] failed for users/${uid}/private/contact:`, err.message);
    return {};
  }
}

// Pending sellers live in sellerApplications (status: 'pending'). Some older
// user documents also carry sellerStatus: 'pending', so both sources are
// unioned to avoid hiding either cohort.
async function getPendingSellerUids() {
  const [applicationsSnap, usersSnap] = await Promise.all([
    adminDb.collection('sellerApplications').where('status', '==', 'pending').get(),
    adminDb.collection('users').where('sellerStatus', '==', 'pending').get(),
  ]);
  const uids = new Set();
  applicationsSnap.docs.forEach((doc) => uids.add(doc.id));
  usersSnap.docs.forEach((doc) => uids.add(doc.id));
  return [...uids];
}

async function getSellerApplication(uid) {
  try {
    const snap = await adminDb.doc(`sellerApplications/${uid}`).get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  } catch (err) {
    return null;
  }
}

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

function generateToken(adminId, permissions, authType = 'legacy') {
  return jwt.sign(
    { role: 'marketplace_admin', adminId, permissions, authType },
    MARKETPLACE_ADMIN_JWT_SECRET,
    { expiresIn: '12h' }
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
    return sendRouteError(req, res, err);
  }
});

/**
 * POST /api/marketplace-admin/session
 * Exchanges a Firebase ID token carrying the marketplaceAdmin custom claim for
 * a short-lived Control Centre session. This is how users assigned from the
 * super admin dashboard enter the portal after their next login.
 */
router.post('/session', async (req, res) => {
  try {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      return res.status(400).json({ success: false, error: 'A Firebase ID token is required' });
    }

    const decoded = await adminAuth.verifyIdToken(idToken, true);
    const claims = decoded || {};
    if (claims.marketplaceAdmin !== true && claims.role !== 'marketplace_admin') {
      return res.status(403).json({ success: false, error: 'Marketplace admin access required' });
    }

    const [userSnap, authUser] = await Promise.all([
      adminDb.doc(`users/${decoded.uid}`).get(),
      adminAuth.getUser(decoded.uid),
    ]);
    const profile = userSnap.exists ? userSnap.data() : {};
    const permissions = DEFAULT_PERMISSIONS;
    const token = generateToken(decoded.uid, permissions, 'firebase');

    return res.json({
      success: true,
      token,
      admin: {
        adminId: decoded.uid,
        uid: decoded.uid,
        username: profile.username || '',
        displayName: profile.displayName || authUser.displayName || '',
        email: authUser.email || decoded.email || '',
        permissions,
      },
    });
  } catch (err) {
    console.error('Marketplace admin session error:', err.code || err.message);
    return res.status(401).json({ success: false, error: 'Could not verify your account' });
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
    return sendRouteError(req, res, err);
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
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/sellers/pending
 * Get all pending seller applications (sellerApplications + legacy field).
 */
router.get('/sellers/pending', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const uids = await getPendingSellerUids();
    const sellers = [];

    for (const uid of uids) {
      const [userSnap, application, contact] = await Promise.all([
        adminDb.doc(`users/${uid}`).get(),
        getSellerApplication(uid),
        getPrivateContact(uid),
      ]);
      const data = userSnap.exists ? userSnap.data() : {};
      const listingsSnap = await adminDb.collection('listings')
        .where('sellerId', '==', uid)
        .get();
      const activeListings = listingsSnap.docs.filter(
        (doc) => doc.data().status === 'active'
      );

      const displayName =
        data.displayName || application?.displayName || application?.desiredSellerName || '';
      const createdAt = data.createdAt || application?.submittedAt || null;

      sellers.push({
        uid,
        username: data.username || displayName || 'Unknown',
        displayName,
        phoneNumber:
          contact.phoneNumber || contact.whatsappNumber || data.phoneNumber ||
          application?.whatsappNumber || '',
        email: contact.email || application?.email || data.email || '',
        createdAt: createdAt?.toDate?.() ? createdAt.toDate().toISOString() : createdAt,
        listingsCount: activeListings.length,
        sellerStatus: 'pending',
      });
    }

    // Sort by creation date, newest first
    sellers.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return res.json({ success: true, sellers });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/sellers/approved
 * Get all approved sellers. Approval is the sellerApproved flag on the user.
 */
router.get('/sellers/approved', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('users')
      .where('sellerApproved', '==', true)
      .get();

    const sellers = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      const contact = await getPrivateContact(doc.id);
      sellers.push({
        uid: doc.id,
        username: data.username || data.displayName || 'Unknown',
        displayName: data.displayName || '',
        phoneNumber:
          contact.phoneNumber || contact.whatsappNumber || data.phoneNumber || '',
        email: contact.email || data.email || '',
        completedSalesCount: data.completedSalesCount || 0,
        sellerStatus: 'approved',
        suspended: data.suspended || false,
      });
    }

    // Sort by sales count descending
    sellers.sort((a, b) => (b.completedSalesCount || 0) - (a.completedSalesCount || 0));

    return res.json({ success: true, sellers });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/orders
 * Get all orders with optional status filter
 */
router.get('/orders', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { status } = req.query;
    const requestedStatus =
      status && status !== 'all' ? ORDER_STATUS_FILTERS[status] || status : null;

    // Avoid composite indexes: query by one field only, then sort/limit in
    // memory. This keeps the endpoint working even before indexes are deployed.
    const snapshot = requestedStatus
      ? await adminDb.collection('orders').where('status', '==', requestedStatus).limit(200).get()
      : await adminDb.collection('orders').orderBy('createdAt', 'desc').limit(100).get();

    const docs = snapshot.docs
      .slice()
      .sort((a, b) => toTimestampMs(b.data().createdAt) - toTimestampMs(a.data().createdAt))
      .slice(0, 100);

    const orders = [];

    for (const doc of docs) {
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
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/payouts/pending
 * Get completed orders awaiting payout
 */
router.get('/payouts/pending', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    // Query completed orders only (single-field index), then sort and filter in
    // memory so this never depends on a composite index being deployed.
    const snapshot = await adminDb.collection('orders')
      .where('status', '==', 'completed')
      .get();

    const completedDocs = snapshot.docs
      .slice()
      .sort((a, b) => toTimestampMs(a.data().completedAt) - toTimestampMs(b.data().completedAt));

    const feePercent = await getPlatformFeePercent();
    const payouts = [];
    for (const doc of completedDocs) {
      const data = doc.data();
      
      // Skip if already paid
      if (data.sellerPaid === true) continue;
      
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
          
          const contact = await getPrivateContact(data.sellerId);
          sellerPhone = contact.phoneNumber || contact.whatsappNumber || sellerData.phoneNumber || sellerData.sellerPhone || '';
        }
      }

      const amount = Number(data.amount) || 0;
      const fee = calculateFee(amount, feePercent);
      const payoutAmount = amount - fee;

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
    return sendRouteError(req, res, err);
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
      pendingSellerUids,
      ordersTodaySnap,
      completedOrdersSnap,
    ] = await Promise.all([
      adminDb.collection('listings').where('status', '==', 'active').get(),
      getPendingSellerUids(),
      adminDb.collection('orders').where('createdAt', '>=', admin.firestore.Timestamp.fromDate(startOfDay)).get(),
      // Avoid composite index by filtering completed orders in memory
      adminDb.collection('orders').where('status', '==', 'completed').get(),
    ]);

    let revenueToday = 0;
    completedOrdersSnap.docs.forEach(doc => {
      const data = doc.data();
      const createdAt = data.createdAt?.toDate?.() ? data.createdAt.toDate() : new Date(data.createdAt);
      if (createdAt >= startOfDay) {
        revenueToday += Number(data.amount) || 0;
      }
    });

    return res.json({
      success: true,
      stats: {
        activeListings: activeListingsSnap.size,
        pendingApprovals: pendingSellerUids.length,
        ordersToday: ordersTodaySnap.size,
        revenueToday,
      }
    });
  } catch (err) {
    return sendRouteError(req, res, err);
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
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/dashboard/overview
 * Get all data for the Overview tab
 */
router.get('/dashboard/overview', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
    const endOfYesterday = new Date(startOfToday.getTime() - 1);

    // Fetch all needed data in parallel
    const [
      allCompletedOrders,
      activeListingsSnap,
      pendingSellerUids,
      totalUsersSnap,
      suspendedSellersSnap,
      ordersTodaySnap,
      recentOrdersSnap,
    ] = await Promise.all([
      adminDb.collection('orders').where('status', '==', 'completed').get(),
      adminDb.collection('listings').where('status', '==', 'active').get(),
      getPendingSellerUids(),
      adminDb.collection('users').get(),
      adminDb.collection('users').where('suspended', '==', true).get(),
      adminDb.collection('orders').where('createdAt', '>=', admin.firestore.Timestamp.fromDate(startOfToday)).get(),
      adminDb.collection('orders').orderBy('createdAt', 'desc').limit(50).get(),
    ]);

    // Calculate revenue metrics
    let totalRevenue = 0;
    let revenueToday = 0;
    let revenueYesterday = 0;
    let ordersCompletedToday = 0;
    let ordersCompletedYesterday = 0;

    allCompletedOrders.docs.forEach(doc => {
      const data = doc.data();
      const amount = Number(data.amount) || 0;
      const createdAt = data.createdAt?.toDate?.() ? data.createdAt.toDate() : new Date(data.createdAt);
      
      totalRevenue += amount;
      
      if (createdAt >= startOfToday) {
        revenueToday += amount;
      } else if (createdAt >= startOfYesterday && createdAt <= endOfYesterday) {
        revenueYesterday += amount;
      }
    });

    // Calculate orders completed today vs yesterday for trend
    allCompletedOrders.docs.forEach(doc => {
      const data = doc.data();
      const completedAt = data.completedAt?.toDate?.() ? data.completedAt.toDate() : new Date(data.completedAt || data.updatedAt);
      if (completedAt >= startOfToday) {
        ordersCompletedToday++;
      } else if (completedAt >= startOfYesterday && completedAt <= endOfYesterday) {
        ordersCompletedYesterday++;
      }
    });

    const feePercent = await getPlatformFeePercent();
    const platformFeesEarned = calculateFee(totalRevenue, feePercent);
    const platformFeesToday = calculateFee(revenueToday, feePercent);
    const platformFeesYesterday = calculateFee(revenueYesterday, feePercent);

    // Calculate trends
    const revenueTrend = revenueYesterday > 0 
      ? Math.round(((revenueToday - revenueYesterday) / revenueYesterday) * 100)
      : (revenueToday > 0 ? 100 : 0);
    const ordersTrend = ordersCompletedYesterday > 0
      ? Math.round(((ordersCompletedToday - ordersCompletedYesterday) / ordersCompletedYesterday) * 100)
      : (ordersCompletedToday > 0 ? 100 : 0);
    const feesTrend = platformFeesYesterday > 0
      ? Math.round(((platformFeesToday - platformFeesYesterday) / platformFeesYesterday) * 100)
      : (platformFeesToday > 0 ? 100 : 0);
    const approvalsTrend = pendingSellerUids.length > 0 ? 0 : 0; // Simplified

    // --- Chart data for the Overview tab (last 30 days) ---
    const CHART_DAYS = 30;
    const chartStatuses = [
      'pending_payment',
      'awaiting_seller_delivery',
      'completed',
      'disputed',
      'payment_failed',
    ];
    const chartStatusLabels = {
      pending_payment: 'Pending payment',
      awaiting_seller_delivery: 'Awaiting delivery',
      completed: 'Completed',
      disputed: 'Disputed',
      payment_failed: 'Payment failed',
    };

    const startOfWindow = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - (CHART_DAYS - 1)
    );
    const startOfWindowMs = startOfWindow.getTime();
    const nowMs = now.getTime();
    const dayKey = (date) => {
      const d = date instanceof Date ? date : new Date(date);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const dayLabel = (date) =>
      date.toLocaleDateString('en-KE', { day: '2-digit', month: 'short' });

    const revenueSeries = [];
    const registrationSeries = [];
    const revenueBuckets = new Map();
    const registrationBuckets = new Map();

    for (let i = CHART_DAYS - 1; i >= 0; i--) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dayKey(day);
      const label = dayLabel(day);
      const revenueBucket = { date: key, label, value: 0 };
      revenueSeries.push(revenueBucket);
      revenueBuckets.set(key, revenueBucket);
      const registrationBucket = { date: key, label, value: 0 };
      registrationSeries.push(registrationBucket);
      registrationBuckets.set(key, registrationBucket);
    }

    allCompletedOrders.docs.forEach((doc) => {
      const data = doc.data();
      const completedMs = toTimestampMs(
        data.completedAt || data.updatedAt || data.createdAt
      );
      if (!completedMs || completedMs < startOfWindowMs || completedMs > nowMs) return;
      const bucket = revenueBuckets.get(dayKey(new Date(completedMs)));
      if (bucket) bucket.value += Number(data.amount) || 0;
    });

    totalUsersSnap.docs.forEach((doc) => {
      const data = doc.data();
      const registeredMs = toTimestampMs(data.createdAt);
      if (!registeredMs || registeredMs < startOfWindowMs || registeredMs > nowMs) return;
      const bucket = registrationBuckets.get(dayKey(new Date(registeredMs)));
      if (bucket) bucket.value += 1;
    });

    const sellerSales = new Map();
    allCompletedOrders.docs.forEach((doc) => {
      const data = doc.data();
      const name =
        data.sellerUsername ||
        data.sellerName ||
        data.sellerDisplayName ||
        'Unknown seller';
      sellerSales.set(name, (sellerSales.get(name) || 0) + 1);
    });
    const topSellers = Array.from(sellerSales, ([name, orders]) => ({ name, orders }))
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 5);

    // Count aggregation keeps this cheap instead of downloading every order.
    let statusCounts = [];
    try {
      statusCounts = await Promise.all(
        chartStatuses.map((status) =>
          adminDb.collection('orders').where('status', '==', status).count().get()
        )
      );
    } catch (err) {
      console.error('Failed to count orders by status:', err.message);
    }
    const countForStatus = (index) => {
      const snapshot = statusCounts[index];
      if (!snapshot || typeof snapshot.data !== 'function') return 0;
      return Number(snapshot.data().count) || 0;
    };
    const statusBreakdown = chartStatuses.map((status, index) => ({
      status,
      label: chartStatusLabels[status],
      count: countForStatus(index),
    }));

    // Build activity feed from recent orders and other events
    const activity = [];
    
    // Add recent order events
    for (const doc of recentOrdersSnap.docs.slice(0, 15)) {
      const data = doc.data();
      const time = data.updatedAt?.toDate?.() || data.createdAt?.toDate?.() || new Date();
      const shortId = String(doc.id).slice(0, 8).toUpperCase();
      
      let event = null;
      if (data.status === 'disputed') {
        event = { type: 'dispute', message: `⚠ Dispute raised on Order #${shortId}`, time, icon: 'alert' };
      } else if (data.status === 'completed') {
        event = { type: 'completed', message: `Order #${shortId} completed`, time, icon: 'check' };
      } else if (data.status === 'awaiting_seller_delivery' && data.paymentStatus === 'paid') {
        event = { type: 'paid', message: `Order #${shortId} paid — KES ${Number(data.amount).toLocaleString('en-KE')}`, time, icon: 'payment' };
      } else if (data.status === 'credentials_submitted') {
        event = { type: 'credentials', message: `@${data.sellerUsername || 'seller'} submitted credentials for Order #${shortId}`, time, icon: 'credentials' };
      } else if (data.status === 'pending_payment') {
        event = { type: 'created', message: `Order #${shortId} created`, time, icon: 'create' };
      }
      
      if (event) activity.push(event);
    }

    // Add recent seller applications (sellerApplications + legacy pending field)
    for (const uid of pendingSellerUids.slice(0, 10)) {
      const [userSnap, application] = await Promise.all([
        adminDb.doc(`users/${uid}`).get(),
        getSellerApplication(uid),
      ]);
      const userData = userSnap.exists ? userSnap.data() : {};
      const time =
        application?.submittedAt?.toDate?.() ||
        userData.createdAt?.toDate?.() ||
        new Date();
      activity.push({
        type: 'seller_application',
        message: `New seller application from @${
          userData.username || userData.displayName ||
          application?.desiredSellerName || application?.displayName || 'unknown'
        }`,
        time,
        icon: 'user-plus',
      });
    }

    // Sort activity by time descending and limit to 15
    activity.sort((a, b) => new Date(b.time) - new Date(a.time));
    const limitedActivity = activity.slice(0, 15).map(a => ({
      type: a.type,
      message: a.message,
      icon: a.icon,
      time: a.time.toISOString ? a.time.toISOString() : new Date(a.time).toISOString(),
      relativeTime: formatRelativeTime(a.time),
    }));

    function formatRelativeTime(date) {
      const diff = Date.now() - new Date(date).getTime();
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return 'Just now';
      if (minutes < 60) return `${minutes}m ago`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}h ago`;
      const days = Math.floor(hours / 24);
      return `${days}d ago`;
    }

    return res.json({
      success: true,
      kpis: {
        totalRevenue,
        revenueTrend,
        platformFeesEarned,
        feesTrend,
        ordersToday: ordersTodaySnap.size,
        ordersTrend,
        pendingApprovals: pendingSellerUids.length,
        approvalsTrend,
      },
      activity: limitedActivity,
      analytics: {
        days: CHART_DAYS,
        revenueSeries,
        registrationSeries,
        statusBreakdown,
        topSellers,
      },
      platformHealth: {
        activeListings: activeListingsSnap.size,
        totalUsers: totalUsersSnap.size,
        suspendedSellers: suspendedSellersSnap.size,
      },
    });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/dashboard/sellers
 * Get sellers grouped by status for Sellers tab
 */
router.get('/dashboard/sellers', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { search } = req.query;
    const searchLower = (search || '').toLowerCase();

    const [pendingUids, approvedSnap, suspendedSnap] = await Promise.all([
      getPendingSellerUids(),
      adminDb.collection('users').where('sellerApproved', '==', true).get(),
      adminDb.collection('users').where('suspended', '==', true).get(),
    ]);

    const buildSeller = async ({ uid, data = {}, application = null, status }) => {
      let activeListingsCount = 0;
      let totalRevenue = 0;
      let totalSales = 0;
      let avgRating = 0;

      const tasks = [getPrivateContact(uid)];
      if (status === 'approved') {
        tasks.push(
          adminDb.collection('listings').where('sellerId', '==', uid).get(),
          adminDb.collection('orders').where('sellerId', '==', uid).get()
        );
      }
      const [contact, listingsSnap, ordersSnap] = await Promise.all(tasks);
      if (listingsSnap) {
        activeListingsCount = listingsSnap.docs.filter(
          (doc) => doc.data().status === 'active'
        ).length;
      }
      if (ordersSnap) {
        ordersSnap.docs
          .filter((doc) => doc.data().status === 'completed')
          .forEach((o) => {
            const amount = Number(o.data().amount) || 0;
            totalRevenue += amount;
            totalSales++;
          });
        avgRating = data.sellerRating || 0;
      }

      const displayName =
        data.displayName || application?.displayName || application?.desiredSellerName || '';
      const createdAt = data.createdAt || application?.submittedAt || null;

      const seller = {
        uid,
        username: data.username || displayName || '',
        displayName,
        phoneNumber:
          contact.phoneNumber || contact.whatsappNumber || data.phoneNumber ||
          data.sellerPhone || application?.whatsappNumber || '',
        email: contact.email || application?.email || data.email || '',
        sellerStatus: status,
        createdAt: createdAt?.toDate?.() ? createdAt.toDate().toISOString() : createdAt,
        approvedAt: data.sellerApprovedAt?.toDate?.() ? data.sellerApprovedAt.toDate().toISOString() : data.sellerApprovedAt,
        suspendedAt: data.suspendedAt?.toDate?.() ? data.suspendedAt.toDate().toISOString() : data.suspendedAt,
        suspensionReason: data.suspensionReason || '',
        warnings: data.warnings || 0,
        completedSalesCount: data.completedSalesCount || 0,
        sellerRating: data.sellerRating || 0,
        applicationReason: application?.bio || application?.applicationReason || application?.reason || '',
        activeListingsCount,
        totalRevenue,
        totalSales,
        avgRating,
      };

      // Apply search filter
      if (searchLower) {
        const match = seller.username.toLowerCase().includes(searchLower) ||
                     seller.displayName.toLowerCase().includes(searchLower) ||
                     seller.phoneNumber.includes(searchLower);
        if (!match) return null;
      }

      return seller;
    };

    const pending = [];
    for (const uid of pendingUids) {
      const [userSnap, application] = await Promise.all([
        adminDb.doc(`users/${uid}`).get(),
        getSellerApplication(uid),
      ]);
      const seller = await buildSeller({
        uid,
        data: userSnap.exists ? userSnap.data() : {},
        application,
        status: 'pending',
      });
      if (seller) pending.push(seller);
    }

    const approved = [];
    for (const doc of approvedSnap.docs) {
      const seller = await buildSeller({ uid: doc.id, data: doc.data(), status: 'approved' });
      if (seller) approved.push(seller);
    }

    const suspended = [];
    for (const doc of suspendedSnap.docs) {
      const seller = await buildSeller({ uid: doc.id, data: doc.data(), status: 'suspended' });
      if (seller) suspended.push(seller);
    }

    // Sort approved by sales count desc, pending/suspended by date desc
    approved.sort((a, b) => b.completedSalesCount - a.completedSalesCount);
    pending.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    suspended.sort((a, b) => new Date(b.suspendedAt || b.createdAt) - new Date(a.suspendedAt || a.createdAt));

    return res.json({ success: true, pending, approved, suspended });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/approve
 * Approve a pending seller application
 */
router.patch('/sellers/:uid/approve', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const userRef = adminDb.doc(`users/${uid}`);
    const [userSnap, application] = await Promise.all([
      userRef.get(),
      getSellerApplication(uid),
    ]);

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    const userData = userSnap.data();
    if (userData.sellerApproved === true) {
      return res.status(400).json({ success: false, error: 'Seller already approved' });
    }

    const isPending =
      application?.status === 'pending' || userData.sellerStatus === 'pending';
    if (!isPending) {
      return res.status(400).json({ success: false, error: 'Seller is not pending approval' });
    }

    await userRef.update({
      role: 'seller',
      sellerStatus: 'approved',
      sellerApproved: true,
      sellerApprovedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    if (application) {
      await adminDb.doc(`sellerApplications/${uid}`).update({
        status: 'approved',
        reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
        reviewedBy: req.marketplaceAdmin.adminId,
      }).catch((err) => {
        console.error('Seller application update failed:', err.message);
      });
    }

    // Send approval email (best effort)
    try {
      await sendSellerApprovedEmail({
        uid,
        sellerName:
          userData.displayName || application?.desiredSellerName ||
          userData.username || 'Seller',
      });
    } catch (emailErr) {
      console.error('Approval email failed:', emailErr);
    }

    await logAction({
      ...auditActor(req),
      action: 'seller.approved',
      targetType: 'seller',
      targetId: uid,
      targetDescription: `@${sellerHandle(userData, uid)}`,
      metadata: {
        sellerName: userData.displayName || '',
        role: 'seller',
      },
    });

    return res.json({ success: true, message: 'Seller approved successfully' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/decline
 * Decline a pending seller application
 */
router.patch('/sellers/:uid/decline', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const { reason } = req.body;
    const userRef = adminDb.doc(`users/${uid}`);
    const [userSnap, application, contact] = await Promise.all([
      userRef.get(),
      getSellerApplication(uid),
      getPrivateContact(uid),
    ]);

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    const userData = userSnap.data();
    if (userData.sellerApproved === true) {
      return res.status(400).json({
        success: false,
        error: 'Approved sellers cannot be declined. Suspend the seller instead.',
      });
    }

    await userRef.update({
      sellerStatus: 'declined',
      sellerApproved: false,
      declineReason: reason || '',
      declinedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    if (application) {
      await adminDb.doc(`sellerApplications/${uid}`).update({
        status: 'rejected',
        rejectionReason: reason || '',
        reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
        reviewedBy: req.marketplaceAdmin.adminId,
      }).catch((err) => {
        console.error('Seller application update failed:', err.message);
      });
    }

    try {
      await sendSellerDeclinedEmail({
        uid,
        email: contact.email || application?.email || userData.email || '',
        sellerName:
          userData.displayName || application?.desiredSellerName ||
          userData.username || 'there',
      });
    } catch (emailErr) {
      console.error('Decline email failed:', emailErr);
    }

    await logAction({
      ...auditActor(req),
      action: 'seller.declined',
      targetType: 'seller',
      targetId: uid,
      targetDescription: `@${sellerHandle(userData, uid)}`,
      metadata: {
        reason: reason || '',
        sellerName: userData.displayName || application?.desiredSellerName || '',
        sellerEmail: contact.email || application?.email || '',
      },
    });

    return res.json({ success: true, message: 'Seller declined' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/suspend
 * Suspend an approved seller
 */
router.patch('/sellers/:uid/suspend', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const { reason } = req.body;
    const userRef = adminDb.doc(`users/${uid}`);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    const userData = userSnap.data();
    if (userData.sellerApproved !== true) {
      return res.status(400).json({ success: false, error: 'Only approved sellers can be suspended' });
    }

    await userRef.update({
      suspended: true,
      suspendedAt: admin.firestore.FieldValue.serverTimestamp(),
      suspensionReason: reason || 'Suspended by marketplace admin',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await logAction({
      ...auditActor(req),
      action: 'seller.suspended',
      targetType: 'seller',
      targetId: uid,
      targetDescription: `@${sellerHandle(userData, uid)}`,
      metadata: {
        reason: reason || 'Suspended by marketplace admin',
        sellerName: userData.displayName || '',
      },
    });

    return res.json({ success: true, message: 'Seller suspended' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * PATCH /api/marketplace-admin/sellers/:uid/reinstate
 * Reinstate a suspended seller
 */
router.patch('/sellers/:uid/reinstate', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { uid } = req.params;
    const userRef = adminDb.doc(`users/${uid}`);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }

    const userData = userSnap.data();
    if (!userData.suspended) {
      return res.status(400).json({ success: false, error: 'Seller is not suspended' });
    }

    await userRef.update({
      suspended: false,
      suspendedAt: admin.firestore.FieldValue.delete(),
      suspensionReason: admin.firestore.FieldValue.delete(),
      warnings: 0,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await logAction({
      ...auditActor(req),
      action: 'seller.reinstated',
      targetType: 'seller',
      targetId: uid,
      targetDescription: `@${sellerHandle(userData, uid)}`,
      metadata: {
        sellerName: userData.displayName || '',
        previousReason: userData.suspensionReason || '',
      },
    });

    return res.json({ success: true, message: 'Seller reinstated' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/dashboard/orders
 * Get orders for Orders tab with filters
 */
router.get('/dashboard/orders', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { status, limit = '100' } = req.query;
    const requestedStatus =
      status && status !== 'all' ? ORDER_STATUS_FILTERS[status] || status : null;
    const resultLimit = Math.min(parseInt(limit, 10) || 100, 500);

    // Query on a single field so Firestore never asks for a composite index.
    // Sorting and limiting happen in memory afterwards.
    const snapshot = requestedStatus
      ? await adminDb.collection('orders').where('status', '==', requestedStatus).limit(500).get()
      : await adminDb.collection('orders').orderBy('createdAt', 'desc').limit(resultLimit).get();

    const docs = snapshot.docs
      .slice()
      .sort((a, b) => toTimestampMs(b.data().createdAt) - toTimestampMs(a.data().createdAt))
      .slice(0, resultLimit);

    const feePercent = await getPlatformFeePercent();
    const orders = [];
    for (const doc of docs) {
      const data = doc.data();
      
      // Get buyer/seller details
      let buyerUsername = data.buyerUsername || '';
      let sellerUsername = data.sellerUsername || '';
      let buyerPhone = data.buyerPhone || '';
      let sellerPhone = data.sellerPhone || '';
      let buyerEmail = data.buyerEmail || '';
      let sellerEmail = data.sellerEmail || '';
      
      if (data.buyerId) {
        const [buyerSnap, contact] = await Promise.all([
          adminDb.doc(`users/${data.buyerId}`).get(),
          getPrivateContact(data.buyerId),
        ]);
        if (buyerSnap.exists) {
          const b = buyerSnap.data();
          buyerUsername = b.username || b.displayName || '';
          buyerEmail = contact.email || b.email || '';
        }
        buyerPhone = contact.phoneNumber || contact.whatsappNumber || buyerPhone;
      }
      
      if (data.sellerId) {
        const [sellerSnap, contact] = await Promise.all([
          adminDb.doc(`users/${data.sellerId}`).get(),
          getPrivateContact(data.sellerId),
        ]);
        if (sellerSnap.exists) {
          const s = sellerSnap.data();
          sellerUsername = s.username || s.displayName || '';
          sellerEmail = contact.email || s.email || '';
        }
        sellerPhone = contact.phoneNumber || contact.whatsappNumber || sellerPhone;
      }

      const amount = Number(data.amount) || 0;
      const fee = calculateFee(amount, feePercent);
      const sellerAmount = amount - fee;

      orders.push({
        id: doc.id,
        shortId: String(doc.id).slice(0, 8).toUpperCase(),
        status: data.status,
        paymentStatus: data.paymentStatus,
        buyerUsername,
        sellerUsername,
        // Convenience aliases used by the Orders tab and detail modal.
        buyerName: buyerUsername,
        sellerName: sellerUsername,
        buyerPhone,
        sellerPhone,
        buyerEmail,
        sellerEmail,
        amount,
        fee,
        sellerAmount,
        disputed: data.status === 'disputed',
        listingTitle: data.listingTitle || '',
        createdAt: data.createdAt?.toDate?.() ? data.createdAt.toDate().toISOString() : data.createdAt,
        paidAt: data.paidAt?.toDate?.() ? data.paidAt.toDate().toISOString() : data.paidAt,
        credentialsSubmittedAt: data.credentialsSubmittedAt?.toDate?.() ? data.credentialsSubmittedAt.toDate().toISOString() : data.credentialsSubmittedAt,
        updatedAt: data.updatedAt?.toDate?.() ? data.updatedAt.toDate().toISOString() : data.updatedAt,
        completedAt: data.completedAt?.toDate?.() ? data.completedAt.toDate().toISOString() : data.completedAt,
        verificationStartedAt: data.verificationStartedAt?.toDate?.() ? data.verificationStartedAt.toDate().toISOString() : data.verificationStartedAt,
        verificationDeadline: data.verificationDeadline?.toDate?.() ? data.verificationDeadline.toDate().toISOString() : data.verificationDeadline,
        disputeReason: data.disputeReason || '',
        disputeDetails: data.disputeDetails || '',
        disputeStatus: data.disputeStatus || '',
        sellerTier: data.sellerTier || '',
        credentials: data.delivery ? {
          email: data.delivery.accountEmail || '',
          password: data.delivery.accountPassword || '',
        } : null,
      });
    }

    return res.json({ success: true, orders });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * POST /api/marketplace-admin/orders/:orderId/rule-buyer
 * Rule in favor of buyer (refund)
 */
router.post('/orders/:orderId/rule-buyer', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.status !== 'disputed') {
      return res.status(400).json({ success: false, error: 'Order is not disputed' });
    }

    // Update order to refunded
    await orderRef.update({
      status: 'refunded',
      escrowStatus: 'refunded',
      disputeStatus: 'resolved',
      disputeResolution: 'buyer_favored',
      resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
      resolvedBy: req.marketplaceAdmin.adminId,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Reactivate listing
    if (order.listingId) {
      await adminDb.collection('listings').doc(order.listingId).update({
        status: 'active',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // Notify buyer and seller of the outcome (best effort)
    try {
      const emailOrder = {
        ...order,
        id: orderId,
        buyerEmail: order.buyerEmail || (order.buyerId ? await getUserEmail(order.buyerId) : null),
      };
      await sendDisputeResolvedEmail(emailOrder, { toRole: 'buyer', resolution: 'refunded' });
      await sendDisputeResolvedEmail(emailOrder, { toRole: 'seller', resolution: 'refunded' });
    } catch (emailErr) {
      console.error(`Dispute resolution email failed for order ${orderId}:`, emailErr);
    }

    await logAction({
      ...auditActor(req),
      action: 'dispute.ruledForBuyer',
      targetType: 'order',
      targetId: orderId,
      targetDescription: `Order #${shortOrderId(orderId)}${
        order.listingTitle ? ` — ${order.listingTitle}` : ''
      }`,
      metadata: {
        amount: Number(order.amount) || 0,
        buyerId: order.buyerId || '',
        sellerId: order.sellerId || '',
        listingId: order.listingId || '',
        disputeReason: order.disputeReason || '',
        resolution: 'buyer_favored',
      },
    });

    return res.json({ success: true, message: 'Ruled in favor of buyer. Order refunded.' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * POST /api/marketplace-admin/orders/:orderId/rule-seller
 * Rule in favor of seller (complete order)
 */
router.post('/orders/:orderId/rule-seller', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    const order = orderSnap.data();
    if (order.status !== 'disputed') {
      return res.status(400).json({ success: false, error: 'Order is not disputed' });
    }

    // Update order to completed
    await orderRef.update({
      status: 'completed',
      escrowStatus: 'released',
      disputeStatus: 'resolved',
      disputeResolution: 'seller_favored',
      resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
      resolvedBy: req.marketplaceAdmin.adminId,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Mark listing as sold
    if (order.listingId) {
      await adminDb.collection('listings').doc(order.listingId).update({
        status: 'sold',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // Increment seller sales count
    if (order.sellerId) {
      await adminDb.collection('users').doc(order.sellerId).update({
        completedSalesCount: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // Notify buyer and seller of the outcome (best effort)
    try {
      const emailOrder = {
        ...order,
        id: orderId,
        buyerEmail: order.buyerEmail || (order.buyerId ? await getUserEmail(order.buyerId) : null),
      };
      await sendDisputeResolvedEmail(emailOrder, { toRole: 'buyer', resolution: 'release' });
      await sendDisputeResolvedEmail(emailOrder, { toRole: 'seller', resolution: 'release' });
    } catch (emailErr) {
      console.error(`Dispute resolution email failed for order ${orderId}:`, emailErr);
    }

    await logAction({
      ...auditActor(req),
      action: 'dispute.ruledForSeller',
      targetType: 'order',
      targetId: orderId,
      targetDescription: `Order #${shortOrderId(orderId)}${
        order.listingTitle ? ` — ${order.listingTitle}` : ''
      }`,
      metadata: {
        amount: Number(order.amount) || 0,
        buyerId: order.buyerId || '',
        sellerId: order.sellerId || '',
        listingId: order.listingId || '',
        disputeReason: order.disputeReason || '',
        resolution: 'seller_favored',
      },
    });

    return res.json({ success: true, message: 'Ruled in favor of seller. Order completed.' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/dashboard/payouts
 * Get pending payouts for Payouts tab
 */
router.get('/dashboard/payouts', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    // Query completed orders only (single-field index), then sort in memory.
    // Filtering sellerPaid in memory also avoids a composite index.
    const snapshot = await adminDb.collection('orders')
      .where('status', '==', 'completed')
      .get();

    const completedDocs = snapshot.docs
      .slice()
      .sort((a, b) => toTimestampMs(a.data().completedAt) - toTimestampMs(b.data().completedAt));

    const feePercent = await getPlatformFeePercent();
    const payouts = [];
    for (const doc of completedDocs) {
      const data = doc.data();
      
      // Skip if already paid
      if (data.sellerPaid === true) continue;
      
      // Get seller contact info
      let sellerPhone = data.sellerPhone || '';
      let sellerDisplayName = data.sellerDisplayName || '';
      let sellerUsername = data.sellerUsername || '';
      let sellerEmail = data.sellerEmail || '';
      
      if (data.sellerId) {
        const [sellerSnap, contact] = await Promise.all([
          adminDb.doc(`users/${data.sellerId}`).get(),
          getPrivateContact(data.sellerId),
        ]);
        if (sellerSnap.exists) {
          const sellerData = sellerSnap.data();
          sellerDisplayName = sellerData.displayName || sellerData.username || '';
          sellerUsername = sellerData.username || '';
          sellerEmail = contact.email || sellerData.email || '';
          sellerPhone =
            contact.phoneNumber ||
            contact.whatsappNumber ||
            sellerData.phoneNumber ||
            sellerData.sellerPhone ||
            sellerPhone;
        }
        sellerPhone =
          contact.phoneNumber || contact.whatsappNumber || sellerPhone;
      }

      const amount = Number(data.amount) || 0;
      const fee = calculateFee(amount, feePercent);
      const payoutAmount = amount - fee;

      payouts.push({
        id: doc.id,
        shortId: String(doc.id).slice(0, 8).toUpperCase(),
        sellerDisplayName,
        sellerUsername,
        sellerPhone,
        // Convenience aliases used by the Payouts tab and mark-paid modal.
        sellerName: sellerDisplayName || sellerUsername,
        sellerEmail,
        mpesaPhone: sellerPhone,
        mpesaName: sellerDisplayName,
        platformFee: fee,
        status: 'pending',
        requestedAt: data.completedAt?.toDate?.() ? data.completedAt.toDate().toISOString() : data.completedAt,
        amount,
        fee,
        payoutAmount,
        buyerUsername: data.buyerUsername || data.buyerDisplayName || '',
        completedAt: data.completedAt?.toDate?.() ? data.completedAt.toDate().toISOString() : data.completedAt,
      });
    }

    const totalPending = payouts.reduce((sum, p) => sum + p.payoutAmount, 0);
    const totalFees = payouts.reduce((sum, p) => sum + p.fee, 0);

    return res.json({ success: true, payouts, totalPending, totalFees, count: payouts.length });
  } catch (err) {
    return sendRouteError(req, res, err);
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

    // Send payout confirmation email to the seller (best effort)
    try {
      if (orderData.sellerId) {
        const feePercent = await getPlatformFeePercent();
        const amount = Number(orderData.amount) || 0;
        const payoutAmount = amount - calculateFee(amount, feePercent);
        const contact = await getPrivateContact(orderData.sellerId);
        const phone =
          contact.phoneNumber || contact.whatsappNumber || orderData.sellerPhone || '';
        const digits = String(phone).replace(/\D/g, '');
        const last4 = digits.length >= 4 ? digits.slice(-4) : '****';

        await sendMarketplacePayoutSentEmail({
          uid: orderData.sellerId,
          orderId,
          amount: payoutAmount,
          last4,
          sellerName: orderData.sellerDisplayName || contact.displayName || '',
        });
      }
    } catch (emailErr) {
      console.error(`Payout email failed for order ${orderId}:`, emailErr);
    }

    await logAction({
      ...auditActor(req),
      action: 'payout.markedPaid',
      targetType: 'payout',
      targetId: orderId,
      targetDescription: `Payout for Order #${shortOrderId(orderId)} to @${
        orderData.sellerUsername || orderData.sellerDisplayName || orderData.sellerId || 'seller'
      }`,
      metadata: {
        amount: Number(orderData.amount) || 0,
        sellerId: orderData.sellerId || '',
        sellerName: orderData.sellerDisplayName || orderData.sellerUsername || '',
        listingTitle: orderData.listingTitle || '',
        sellerPaid: true,
      },
    });

    return res.json({ success: true, message: 'Payout marked as paid' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/dashboard/listings
 * Get listings for Listings tab
 */
router.get('/dashboard/listings', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { status = 'active', search } = req.query;
    const searchLower = (search || '').toLowerCase();

    // Query on a single field so no composite index is required.
    const snapshot = status && status !== 'all'
      ? await adminDb.collection('listings').where('status', '==', status).limit(200).get()
      : await adminDb.collection('listings').orderBy('createdAt', 'desc').limit(200).get();

    const docs = snapshot.docs
      .slice()
      .sort((a, b) => toTimestampMs(b.data().createdAt) - toTimestampMs(a.data().createdAt))
      .slice(0, 200);

    const listings = [];
    for (const doc of docs) {
      const data = doc.data();
      
      const sellerName =
        data.sellerName || data.sellerDisplayName || data.sellerUsername || '';

      // Apply search filter
      if (searchLower) {
        const titleMatch = (data.title || '').toLowerCase().includes(searchLower);
        const sellerMatch = sellerName.toLowerCase().includes(searchLower);
        if (!titleMatch && !sellerMatch) continue;
      }

      listings.push({
        id: doc.id,
        title: data.title || '',
        sellerName,
        sellerUsername: data.sellerUsername || data.sellerName || '',
        sellerDisplayName: sellerName,
        sellerTier: data.sellerTier || '',
        price: Number(data.price) || 0,
        status: data.status || '',
        viewCount: data.viewCount || 0,
        featured: data.featured || false,
        createdAt: data.createdAt?.toDate?.() ? data.createdAt.toDate().toISOString() : data.createdAt,
        tier: data.tier || '',
        platform: data.platform || '',
        goldCoins: data.goldCoins || 0,
        gp: data.gp || 0,
        featuredPlayers: data.featuredPlayers || [],
        photos: data.photos || [],
        images: data.images || data.photos || [],
        description: data.description || '',
      });
    }

    return res.json({ success: true, listings });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * PATCH /api/marketplace-admin/listings/:listingId/remove
 * Remove a listing (set status to 'removed')
 */
router.patch('/listings/:listingId/remove', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { listingId } = req.params;
    const listingRef = adminDb.collection('listings').doc(listingId);
    const listingSnap = await listingRef.get();

    if (!listingSnap.exists) {
      return res.status(404).json({ success: false, error: 'Listing not found' });
    }

    const listingData = listingSnap.data();
    await listingRef.update({
      status: 'removed',
      removedAt: admin.firestore.FieldValue.serverTimestamp(),
      removedBy: req.marketplaceAdmin.adminId,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // TODO: Send notification to seller

    const listingSeller =
      listingData.sellerUsername ||
      listingData.sellerName ||
      listingData.sellerDisplayName ||
      listingData.sellerId ||
      'seller';

    await logAction({
      ...auditActor(req),
      action: 'listing.removed',
      targetType: 'listing',
      targetId: listingId,
      targetDescription: `@${listingSeller}'s listing '${listingData.title || 'Untitled'}'`,
      metadata: {
        listingTitle: listingData.title || '',
        sellerId: listingData.sellerId || '',
        previousStatus: listingData.status || '',
        price: Number(listingData.price) || 0,
      },
    });

    return res.json({ success: true, message: 'Listing removed' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * PATCH /api/marketplace-admin/listings/:listingId/flag
 * Flag a listing as suspicious
 */
router.patch('/listings/:listingId/flag', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { listingId } = req.params;
    const listingRef = adminDb.collection('listings').doc(listingId);
    const listingSnap = await listingRef.get();

    if (!listingSnap.exists) {
      return res.status(404).json({ success: false, error: 'Listing not found' });
    }

    const listingData = listingSnap.data();
    await listingRef.update({
      flagged: true,
      flaggedAt: admin.firestore.FieldValue.serverTimestamp(),
      flaggedBy: req.marketplaceAdmin.adminId,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // TODO: Send warning to seller

    const listingSeller =
      listingData.sellerUsername ||
      listingData.sellerName ||
      listingData.sellerDisplayName ||
      listingData.sellerId ||
      'seller';

    await logAction({
      ...auditActor(req),
      action: 'listing.flagged',
      targetType: 'listing',
      targetId: listingId,
      targetDescription: `@${listingSeller}'s listing '${listingData.title || 'Untitled'}'`,
      metadata: {
        listingTitle: listingData.title || '',
        sellerId: listingData.sellerId || '',
        status: listingData.status || '',
        price: Number(listingData.price) || 0,
      },
    });

    return res.json({ success: true, message: 'Listing flagged' });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/notifications
 * Get unread notifications for the bell icon
 */
router.get('/notifications', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    // This would ideally query a dedicated adminNotifications collection
    // For now, compute from live data
    
    const now = new Date();
    const fiveHoursAgo = new Date(now.getTime() - 5 * 60 * 60 * 1000);
    
    const [
      pendingSellerUids,
      disputedOrdersSnap,
      staleOrdersSnap,
      warnedSellersSnap,
    ] = await Promise.all([
      getPendingSellerUids(),
      adminDb.collection('orders').where('status', '==', 'disputed').get(),
      // Single-field query only; the time cutoff is applied in memory so no
      // composite index is needed.
      adminDb.collection('orders')
        .where('status', '==', 'awaiting_seller_delivery')
        .get(),
      adminDb.collection('users')
        .where('warnings', '>=', 2)
        .get(),
    ]);

    const notifications = [];
    
    for (const uid of pendingSellerUids) {
      const [userSnap, application] = await Promise.all([
        adminDb.doc(`users/${uid}`).get(),
        getSellerApplication(uid),
      ]);
      const data = userSnap.exists ? userSnap.data() : {};
      const submittedAt =
        application?.submittedAt?.toDate?.() || data.createdAt?.toDate?.() || new Date();
      notifications.push({
        type: 'seller_application',
        title: 'New Seller Application',
        message: `@${
          data.username || data.displayName ||
          application?.desiredSellerName || application?.displayName || 'unknown'
        } applied to be a seller`,
        time: submittedAt.toISOString(),
        link: '/sellers?tab=pending',
      });
    }
    
    disputedOrdersSnap.docs.forEach(doc => {
      const data = doc.data();
      notifications.push({
        type: 'dispute',
        title: 'Dispute Raised',
        message: `Order #${String(doc.id).slice(0, 8).toUpperCase()} has a dispute`,
        time: data.disputedAt?.toDate?.() ? data.disputedAt.toDate().toISOString() : new Date().toISOString(),
        link: `/orders?status=disputed`,
      });
    });
    
    staleOrdersSnap.docs
      .filter((doc) => {
        const createdAtMs = toTimestampMs(doc.data().createdAt);
        return createdAtMs > 0 && createdAtMs <= fiveHoursAgo.getTime();
      })
      .forEach((doc) => {
        notifications.push({
          type: 'stale_order',
          title: 'Order Stuck',
          message: `Order #${String(doc.id).slice(0, 8).toUpperCase()} awaiting delivery >5h`,
          time: new Date().toISOString(),
          link: `/orders?status=awaiting_seller_delivery`,
        });
      });

    warnedSellersSnap.docs
      .filter((doc) => doc.data().suspended !== true)
      .forEach((doc) => {
        const data = doc.data();
        notifications.push({
          type: 'seller_warning',
          title: 'Seller Approaching Ban',
          message: `@${data.username || data.displayName || 'unknown'} has ${data.warnings || 2} warnings`,
          time: new Date().toISOString(),
          link: `/sellers?tab=approved`,
        });
      });

    // Sort by time descending
    notifications.sort((a, b) => new Date(b.time) - new Date(a.time));

    return res.json({ 
      success: true, 
      notifications: notifications.slice(0, 20),
      unreadCount: notifications.length,
    });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

module.exports = router;