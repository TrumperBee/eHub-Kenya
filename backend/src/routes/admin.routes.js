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
const { admin, adminDb, adminAuth } = require('../services/firebaseAdmin');
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const { runOverdueSellerCheck } = require('../services/sellerOverdueSweep');
const { approveSellerApplication, VALID_SELLER_UID } = require('../services/sellerApproval');
const { declineSellerApplication } = require('../services/sellerDecline');
const { sendSellerApprovedEmail, sendSellerDeclinedEmail, sendSellerPayoutSentEmail } = require('../services/emailService');
const { notifySellerPayoutSent } = require('../services/payoutNotification');
const { sellerPayout } = require('../utils/payouts');
const {
  normalizeAccountLinkType,
  requiresUnlinkAcknowledgment,
} = require('../services/handoverStages');
const {
  getPlatformFeePercent,
  getOrders,
  getPayouts,
  getSoldAccounts,
  getOrderById,
  getOverviewStats,
} = require('../services/adminData');
const { sendBuyerMessageFromAdmin } = require('../services/adminOrderMessage');
const { uploadImages } = require('../services/cloudflareService');
const { logAction } = require('../services/auditLog');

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
 * Shared data endpoints for the super admin Command Center.
 *
 * Every handler below calls the same services/adminData functions as the
 * marketplace admin Control Centre, so Orders, Payouts, Sold Accounts and the
 * Overview return identical figures and status labels in both dashboards.
 * Reads run through the Admin SDK (no client security-rule or orderBy-field
 * surprises), and permissions stay here at the super-admin boundary.
 */
router.get('/orders', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    return res.json(await getOrders(req.query));
  } catch (err) {
    return next(err);
  }
});

router.get('/payouts', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    return res.json(await getPayouts());
  } catch (err) {
    return next(err);
  }
});

router.get('/sold-accounts', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    return res.json(await getSoldAccounts(req.query));
  } catch (err) {
    return next(err);
  }
});

router.get('/orders/:orderId', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const order = await getOrderById(req.params.orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/:orderId/message-buyer
 * Sold Accounts "Message buyer": writes to the order chat as eHub Market
 * Support and notifies the buyer. Same shared helper as the Marketplace Admin
 * Control Centre endpoint.
 */
router.post('/orders/:orderId/message-buyer', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const result = await sendBuyerMessageFromAdmin({
      orderId,
      message: req.body?.message,
      actor: { uid: req.user.uid, email: req.user.email || '' },
    });
    await logAction({
      actorUid: req.user.uid,
      actorEmail: req.user.email || '',
      actorRole: 'superAdmin',
      action: 'order.messageBuyer',
      targetType: 'order',
      targetId: orderId,
      targetDescription: `Message buyer on order #${String(orderId).slice(0, 8).toUpperCase()}`,
      metadata: { messageLength: result.message.length },
      ip: req.ip,
    });
    return res.json(result);
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    return next(err);
  }
});

router.get('/overview', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    return res.json(await getOverviewStats());
  } catch (err) {
    return next(err);
  }
});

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

        const feePercent = await getPlatformFeePercent();
        await notifySellerPayoutSent({
          uid: sellerId,
          orderId,
          amount: sellerPayout(order.amount, feePercent),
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
 * POST /api/admin/sellers/:uid/decline
 * Declines a pending seller application through the same shared sequence as
 * the Control Centre: user profile + application document updated, declined
 * email sent (best effort) and an audit entry written. The super admin UI
 * calls this instead of writing sellerApplications/{uid} from the browser.
 */
router.post('/sellers/:uid/decline', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const { uid } = req.params;
    if (!VALID_SELLER_UID.test(uid)) {
      return res.status(400).json({ success: false, error: 'Invalid seller id' });
    }
    const reason = String(req.body?.reason || '').trim();

    const userRef = adminDb.doc(`users/${uid}`);
    const applicationRef = adminDb.doc(`sellerApplications/${uid}`);
    const [userSnap, applicationSnap] = await Promise.all([
      userRef.get(),
      applicationRef.get(),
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

    const sellerName =
      userData.displayName ||
      (applicationSnap.exists ? applicationSnap.data().desiredSellerName : '') ||
      userData.username ||
      '';

    const result = await declineSellerApplication({
      uid,
      reason,
      adminUid: req.user.uid,
      userRef,
      applicationRef,
      hasApplication: applicationSnap.exists,
      sendDeclined: ({ uid: declinedUid }) =>
        sendSellerDeclinedEmail({ uid: declinedUid, sellerName }),
      serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
    });

    await logAction({
      actorUid: req.user.uid,
      actorEmail: req.user.email || '',
      actorRole: 'superAdmin',
      action: 'seller.declined',
      targetType: 'seller',
      targetId: uid,
      targetDescription: `@${userData.username || userData.displayName || uid}`,
      metadata: { reason, sellerName },
      ip: req.ip,
    });

    return res.json({ success: true, ...result, message: 'Seller declined' });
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
      accountLinkType,
      unlinkAcknowledged,
    } = req.body;

    const normalizedLinkType = normalizeAccountLinkType(accountLinkType);
    if (!normalizedLinkType) {
      return res.status(400).json({
        success: false,
        error: 'Select how the account is linked (Konami ID only, Google Play, Apple, Facebook or Other).',
      });
    }
    if (requiresUnlinkAcknowledgment(normalizedLinkType) && unlinkAcknowledged !== true) {
      return res.status(400).json({
        success: false,
        error: 'Confirm the account will be unlinked before handover.',
      });
    }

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
      accountLinkType: normalizedLinkType,
      unlinkAcknowledged: requiresUnlinkAcknowledgment(normalizedLinkType) ? unlinkAcknowledged === true : false,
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

const MARKETPLACE_ADMIN_CLAIM = 'marketplaceAdmin';
const LEGACY_MARKETPLACE_ADMIN_ROLE = 'marketplace_admin';

const hasMarketplaceAdminClaim = (claims = {}) =>
  claims?.marketplaceAdmin === true;

/** Firestore Timestamp / Date / ISO string / epoch millis -> ISO string. */
function isoDateOrNull(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') {
    const date = value.toDate();
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Every Firebase Auth user, across all pages (listUsers caps at 1000). */
async function listAllAuthUsers() {
  const users = [];
  let pageToken;
  do {
    const page = await adminAuth.listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

function marketplaceAdminPayload(authUser, profile = {}) {
  const claims = authUser.customClaims || {};
  return {
    uid: authUser.uid,
    displayName: profile.displayName || authUser.displayName || '',
    username: profile.username || '',
    email: authUser.email || '',
    photoURL: profile.photoURL || authUser.photoURL || null,
    assignedAt:
      isoDateOrNull(profile.marketplaceAdminAssignedAt) ||
      isoDateOrNull(claims.marketplaceAdminAssignedAt),
    lastSignInAt: isoDateOrNull(authUser.metadata?.lastSignInTime),
  };
}

async function getAuthUserByIdOrEmail(uid, email) {
  try {
    if (uid) return await adminAuth.getUser(uid);
    return await adminAuth.getUserByEmail(email);
  } catch (err) {
    if (err.code === 'auth/user-not-found') return null;
    throw err;
  }
}

/**
 * GET /api/admin/marketplace-admins
 * List every user holding the marketplace admin custom claim. Display details
 * come from the public profile document; email and last sign-in come from
 * Firebase Auth, which is the source of truth for the role.
 */
router.get('/marketplace-admins', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const authUsers = await listAllAuthUsers();
    const claimed = authUsers.filter((user) => hasMarketplaceAdminClaim(user.customClaims));

    const admins = await Promise.all(
      claimed.map(async (authUser) => {
        const profileSnap = await adminDb
          .doc(`users/${authUser.uid}`)
          .get()
          .catch(() => null);
        return marketplaceAdminPayload(
          authUser,
          profileSnap?.exists ? profileSnap.data() : {}
        );
      })
    );

    admins.sort((a, b) => new Date(b.assignedAt || 0) - new Date(a.assignedAt || 0));

    return res.json({ success: true, admins, count: admins.length });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/assign-marketplace-admin
 * Grants the marketplaceAdmin custom claim to an existing registered Firebase
 * user identified by { uid } or { email }. The super admin never sees or sets
 * a password: the user signs in with their own eHub Market account.
 */
router.post('/assign-marketplace-admin', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const uidInput = String(req.body?.uid || '').trim();
    const emailInput = String(req.body?.email || '').trim();
    if (!uidInput && !emailInput) {
      return res.status(400).json({ success: false, error: 'A user id or email is required' });
    }

    const authUser = await getAuthUserByIdOrEmail(uidInput, emailInput);
    if (!authUser) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    const uid = authUser.uid;

    const userRef = adminDb.doc(`users/${uid}`);
    const userSnap = await userRef.get().catch(() => null);
    const profile = userSnap?.exists ? userSnap.data() : {};

    const existingClaims = authUser.customClaims || {};
    const assignedAt = Date.now();
    const nextClaims = {
      ...existingClaims,
      [MARKETPLACE_ADMIN_CLAIM]: true,
      marketplaceAdminAssignedAt: assignedAt,
    };
    // Drop the role name used by the retired JWT system so only the custom
    // claim can ever grant access.
    if (nextClaims.role === LEGACY_MARKETPLACE_ADMIN_ROLE) delete nextClaims.role;

    await adminAuth.setCustomUserClaims(uid, nextClaims);
    // Force a fresh sign-in so the new claim is picked up immediately.
    await adminAuth.revokeRefreshTokens(uid);

    // The claim is the source of truth. Mirror the role onto the profile for
    // auditability and Firestore consumers, but never fail the assignment if
    // that write hiccups.
    try {
      await userRef.set(
        {
          role: 'marketplaceAdmin',
          [MARKETPLACE_ADMIN_CLAIM]: true,
          marketplaceAdminAssignedAt: admin.firestore.FieldValue.serverTimestamp(),
          marketplaceAdminAssignedBy: req.user.uid,
          marketplaceAdminAssignedByEmail: req.user.email || '',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    } catch (profileErr) {
      console.error(`Marketplace admin profile mirror failed for ${uid}:`, profileErr.message);
    }

    const admin = marketplaceAdminPayload(
      { ...authUser, customClaims: nextClaims },
      { ...profile, marketplaceAdminAssignedAt: assignedAt }
    );

    await logAction({
      actorUid: req.user.uid,
      actorEmail: req.user.email || '',
      actorRole: 'superAdmin',
      action: 'admin.assigned',
      targetType: 'admin',
      targetId: uid,
      targetDescription: `Granted marketplace admin access to ${
        admin.displayName || admin.email || uid
      }`,
      metadata: {
        targetEmail: admin.email || '',
        targetDisplayName: admin.displayName || '',
      },
      ip: req.ip,
    });

    return res.json({
      success: true,
      message: `${admin.displayName || 'This user'} is now a Marketplace Admin`,
      admin,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/revoke-marketplace-admin
 * Removes the custom claim, revokes refresh tokens (so the Control Centre
 * session dies immediately) and clears the public profile flag.
 */
router.post('/revoke-marketplace-admin', verifyFirebaseToken, requireAdmin, async (req, res, next) => {
  try {
    const uid = String(req.body?.uid || '').trim();
    if (!uid) {
      return res.status(400).json({ success: false, error: 'A user id is required' });
    }

    let authUser;
    try {
      authUser = await adminAuth.getUser(uid);
    } catch (err) {
      if (err.code === 'auth/user-not-found') {
        return res.status(404).json({ success: false, error: 'User not found' });
      }
      throw err;
    }

    const nextClaims = { ...(authUser.customClaims || {}) };
    delete nextClaims[MARKETPLACE_ADMIN_CLAIM];
    delete nextClaims.marketplaceAdminAssignedAt;
    if (nextClaims.role === LEGACY_MARKETPLACE_ADMIN_ROLE) delete nextClaims.role;

    await adminAuth.setCustomUserClaims(uid, nextClaims);
    // A removed admin must not keep an active refresh token that can mint a
    // fresh id token carrying the old claim.
    await adminAuth.revokeRefreshTokens(uid);

    // The claim is already gone; the profile mirror is best-effort.
    try {
      await adminDb.doc(`users/${uid}`).set(
        {
          role: admin.firestore.FieldValue.delete(),
          [MARKETPLACE_ADMIN_CLAIM]: admin.firestore.FieldValue.delete(),
          marketplaceAdminRevokedAt: admin.firestore.FieldValue.serverTimestamp(),
          marketplaceAdminRevokedBy: req.user.uid,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    } catch (profileErr) {
      console.error(`Marketplace admin profile revoke mirror failed for ${uid}:`, profileErr.message);
    }

    const profileSnap = await adminDb.doc(`users/${uid}`).get().catch(() => null);
    const profile = profileSnap?.exists ? profileSnap.data() : {};
    const name = profile.displayName || authUser.displayName || authUser.email || 'This user';

    await logAction({
      actorUid: req.user.uid,
      actorEmail: req.user.email || '',
      actorRole: 'superAdmin',
      action: 'admin.revoked',
      targetType: 'admin',
      targetId: uid,
      targetDescription: `Revoked marketplace admin access from ${name}`,
      metadata: {
        targetEmail: authUser.email || '',
        targetDisplayName: name,
      },
      ip: req.ip,
    });

    return res.json({
      success: true,
      uid,
      message: `${name} no longer has Marketplace Admin access`,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
