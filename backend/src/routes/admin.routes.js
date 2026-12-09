// Admin-only order administration.
//
// Orders are written exclusively by the backend (see firestore.rules), so the
// two actions the admin console needs are exposed here instead of letting the
// browser mutate the order document:
//
//   POST /api/admin/orders/:orderId/payout-paid   — record a manual seller payout
//   POST /api/admin/orders/:orderId/under-review  — move a dispute to review
//   POST /api/admin/run-overdue-check             — force a seller overdue sweep
//
// SECURITY: every handler re-checks the caller's verified token email against
// ADMIN_EMAIL. Route-level gating is not enough on its own because a valid
// Firebase token only proves identity, not privilege.

const express = require('express');
const router = express.Router();
const { admin, adminDb } = require('../services/firebaseAdmin');
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const { runOverdueSellerCheck } = require('../services/sellerOverdueSweep');
const { approveSellerApplication, VALID_SELLER_UID } = require('../services/sellerApproval');
const { sendSellerApprovedEmail, sendSellerPayoutSentEmail } = require('../services/emailService');
const { notifySellerPayoutSent } = require('../services/payoutNotification');
const { sellerPayout } = require('../utils/payouts');
const { uploadImages } = require('../services/cloudflareService');
const bcrypt = require('bcrypt');

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim();

function isAdmin(req) {
  if (!req.user || !req.user.email) return false;
  // If ADMIN_EMAIL is unset there is no admin identity to compare against, so
  // fail closed rather than treating every signed-in user as an admin.
  if (!ADMIN_EMAIL) return false;
  return req.user.email === ADMIN_EMAIL;
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) {
    return res.status(403).json({ success: false, error: 'Admin access required' });
  }
  return next();
}

const orderRef = (orderId) => adminDb.collection('orders').doc(orderId);

async function loadOrder(orderId) {
  const snap = await orderRef(orderId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...snap.data() };
}

/**
 * POST /api/admin/orders/:orderId/payout-paid
 * Marks the seller payout for a completed order as paid. Idempotent: a second
 * call is rejected so the payout timestamp cannot be rewritten. After the
 * write, the seller gets an email + in-app notice with the M-Pesa last four.
 */
router.post('/orders/:orderId/payout-paid', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const order = await loadOrder(orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    if (order.status !== 'completed') {
      return res.status(400).json({
        success: false,
        error: 'Only completed orders can be marked as paid out',
      });
    }
    if (order.sellerPaid === true) {
      return res.status(409).json({ success: false, error: 'Payout already recorded' });
    }

    await orderRef(orderId).update({
      sellerPaid: true,
      sellerPaidAt: admin.firestore.FieldValue.serverTimestamp(),
      sellerPaidBy: req.user.uid,
      sellerPaidByEmail: req.user.email || '',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // The payout is saved. Everything below is best-effort so a delivery
    // problem cannot make an already-sent payout look like it failed.
    try {
      const sellerId = order.sellerId;
      if (sellerId) {
        const [publicResult, privateResult] = await Promise.allSettled([
          adminDb.doc(`users/${sellerId}`).get(),
          adminDb.doc(`users/${sellerId}/private/contact`).get(),
        ]);
        const publicSnap = publicResult.status === 'fulfilled' ? publicResult.value : null;
        const privateSnap = privateResult.status === 'fulfilled' ? privateResult.value : null;
        const profile = publicSnap?.exists ? publicSnap.data() : {};
        const contact = privateSnap?.exists ? privateSnap.data() : {};
        const phoneNumber =
          contact.phoneNumber || contact.whatsappNumber ||
          profile.phoneNumber || profile.sellerWhatsapp ||
          order.sellerPhone || '';

        await notifySellerPayoutSent({
          uid: sellerId,
          orderId,
          amount: sellerPayout(order.amount),
          phoneNumber,
          sellerName:
            profile.displayName || profile.sellerDisplayName ||
            order.sellerDisplayName || profile.username || '',
          listingTitle: order.listingTitle || '',
          sendEmail: sendSellerPayoutSentEmail,
          createNotification: async ({ userId, title, message, type, orderId: relatedOrderId }) => {
            await adminDb.collection('notifications').add({
              userId,
              title,
              message,
              type,
              orderId: relatedOrderId || null,
              read: false,
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          },
        });
      }
    } catch (notifyErr) {
      console.error(`Payout notice failed for order ${orderId}:`, notifyErr);
    }

    return res.json({ success: true, orderId });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/:orderId/under-review
 * Records that the admin has picked up a disputed order.
 */
router.post(
  '/orders/:orderId/under-review',
  verifyFirebaseToken,
  requireAdmin,
  async (req, res, next) => {
    try {
      const { orderId } = req.params;
      const order = await loadOrder(orderId);
      if (!order) {
        return res.status(404).json({ success: false, error: 'Order not found' });
      }
      if (order.status !== 'disputed' && order.disputeStatus !== 'open') {
        return res.status(400).json({
          success: false,
          error: 'Order is not an open dispute',
        });
      }

      await orderRef(orderId).update({
        disputeStatus: 'under_review',
        adminReviewRequired: false,
        disputeUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        adminReviewerId: req.user.uid,
        adminReviewerName: req.user.name || req.user.email || 'Admin',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return res.json({ success: true, orderId });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/admin/run-overdue-check
 * Runs the seller overdue-credential sweep immediately (5h reminder, 24h flag,
 * auto-suspend at 3 warnings). The same pass runs at boot and hourly; this
 * route lets an admin verify or force it without waiting for the interval.
 */
router.post('/run-overdue-check', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const result = await runOverdueSellerCheck();
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/sellers/:uid/approve
 * Persists a seller approval in both Firestore documents, then sends the
 * welcome email. The email is idempotent per uid, so re-approving a seller
 * never sends a second welcome message.
 */
router.post('/sellers/:uid/approve', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { uid } = req.params;
    if (!VALID_SELLER_UID.test(uid)) {
      return res.status(400).json({ success: false, error: 'Invalid seller id' });
    }

    const userRef = adminDb.doc(`users/${uid}`);
    const applicationRef = adminDb.doc(`sellerApplications/${uid}`);
    const [userSnap, applicationSnap] = await Promise.all([userRef.get(), applicationRef.get()]);
    if (!userSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }
    if (!applicationSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller application not found' });
    }

    const result = await approveSellerApplication({
      uid,
      adminUid: req.user.uid,
      sellerName: userSnap.data().displayName || '',
      userRef,
      applicationRef,
      sendWelcome: sendSellerApprovedEmail,
      serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/create-listing-as-seller
 * Super admin only — creates a listing attributed to any approved seller.
 * The listing appears exactly as if that seller posted it.
 */
router.post('/create-listing-as-seller', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const {
      sellerId,
      title,
      description,
      tier,
      platform,
      price,
      goldCoins,
      gp,
      featuredPlayers,
      photoUrls,
    } = req.body;

    // Validate required fields
    if (!sellerId || !title || !description || !tier || !platform || !price) {
      return res.status(400).json({ success: false, error: 'All required fields must be provided' });
    }

    // Verify seller exists and is approved
    const sellerRef = adminDb.doc(`users/${sellerId}`);
    const sellerSnap = await sellerRef.get();
    if (!sellerSnap.exists) {
      return res.status(404).json({ success: false, error: 'Seller not found' });
    }
    const sellerData = sellerSnap.data();
    if ((sellerData.sellerApproved !== true && sellerData.sellerStatus !== 'approved') || sellerData.suspended === true) {
      return res.status(400).json({ success: false, error: 'Seller must be approved and not suspended' });
    }

    // Validate tier
    const validTiers = ['bronze', 'silver', 'gold', 'legendary'];
    if (!validTiers.includes(tier)) {
      return res.status(400).json({ success: false, error: 'Invalid tier' });
    }

    // Validate platform
    const validPlatforms = ['android', 'ios', 'both'];
    if (!validPlatforms.includes(platform)) {
      return res.status(400).json({ success: false, error: 'Invalid platform' });
    }

    // Validate price
    const priceNum = Number(price);
    if (!priceNum || priceNum < 100 || priceNum > 500000) {
      return res.status(400).json({ success: false, error: 'Price must be between KES 100 and 500,000' });
    }

    // Validate description length
    if (description.length < 30 || description.length > 1000) {
      return res.status(400).json({ success: false, error: 'Description must be 30-1000 characters' });
    }

    // Validate title length
    if (title.length > 80) {
      return res.status(400).json({ success: false, error: 'Title must be 80 characters or less' });
    }

    // Upload photos if provided
    let uploadedPhotoUrls = [];
    if (photoUrls && photoUrls.length > 0) {
      // photoUrls are expected to be base64 data URLs or similar that we need to upload to R2
      // For now, assume they are already uploaded URLs from frontend
      uploadedPhotoUrls = photoUrls.slice(0, 5);
    }

    // Create the listing with seller's info
    const listingRef = await adminDb.collection('listings').add({
      sellerId,
      sellerName: sellerData.displayName || sellerData.username || '',
      sellerUsername: sellerData.username || '',
      sellerPhotoURL: sellerData.photoURL || null,
      sellerRating: sellerData.sellerRating || 0,
      title: title.trim(),
      description: description.trim(),
      tier,
      platform,
      price: priceNum,
      goldCoins: Number(goldCoins) || 0,
      gp: Number(gp) || 0,
      featuredPlayers: Array.isArray(featuredPlayers) ? featuredPlayers : [],
      photos: uploadedPhotoUrls,
      status: 'active',
      viewCount: 0,
      featured: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return res.json({ success: true, listingId: listingRef.id, message: 'Listing created successfully' });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/sellers/approved
 * Get all approved sellers for the "Upload Account" dropdown
 */
router.get('/sellers/approved', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('users')
      .where('sellerApproved', '==', true)
      .get();

    const sellers = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      sellers.push({
        uid: doc.id,
        username: data.username || data.displayName || 'Unknown',
        displayName: data.displayName || '',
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
 * GET /api/admin/marketplace-admins
 * List all marketplace admin accounts (no password hashes)
 */
router.get('/marketplace-admins', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const snapshot = await adminDb.collection('marketplaceAdmins')
      .orderBy('createdAt', 'desc')
      .get();

    const admins = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      admins.push({
        adminId: doc.id,
        username: data.username || '',
        displayName: data.displayName || '',
        createdAt: data.createdAt?.toDate?.() ? data.createdAt.toDate().toISOString() : data.createdAt,
        permissions: data.permissions || [],
      });
    }

    return res.json({ success: true, admins });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/marketplace-admins/create
 * Create a new marketplace admin account
 */
router.post('/marketplace-admins/create', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { displayName, username, password } = req.body;

    if (!displayName || !username || !password) {
      return res.status(400).json({ success: false, error: 'Display name, username, and password required' });
    }

    if (username.length < 3 || username.length > 30) {
      return res.status(400).json({ success: false, error: 'Username must be 3-30 characters' });
    }

    // Validate username format: letters, numbers, underscore only
    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      return res.status(400).json({ success: false, error: 'Username can only contain letters, numbers, and underscores' });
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
      permissions: ['sellers_view', 'sellers_approve', 'orders_view', 'orders_manage', 'payouts_view', 'payouts_manage', 'overview_view', 'activity_view'],
    });

    return res.json({
      success: true,
      adminId: adminRef.id,
      message: `Marketplace admin account created. Share these credentials with your partner: Username: ${username}`,
      admin: {
        adminId: adminRef.id,
        username,
        displayName,
      }
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/marketplace-admins/:adminId/reset-password
 * Reset password for a marketplace admin
 */
router.post('/marketplace-admins/:adminId/reset-password', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { adminId } = req.params;
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'New password must be at least 8 characters' });
    }

    const adminRef = adminDb.collection('marketplaceAdmins').doc(adminId);
    const adminDoc = await adminRef.get();

    if (!adminDoc.exists) {
      return res.status(404).json({ success: false, error: 'Marketplace admin not found' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await adminRef.update({ passwordHash, updatedAt: admin.firestore.FieldValue.serverTimestamp() });

    return res.json({ success: true, message: 'Password reset successfully' });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/admin/marketplace-admins/:adminId
 * Delete a marketplace admin account
 */
router.delete('/marketplace-admins/:adminId', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { adminId } = req.params;

    const adminRef = adminDb.collection('marketplaceAdmins').doc(adminId);
    const adminDoc = await adminRef.get();

    if (!adminDoc.exists) {
      return res.status(404).json({ success: false, error: 'Marketplace admin not found' });
    }

    await adminRef.delete();

    return res.json({ success: true, message: 'Marketplace admin deleted' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
