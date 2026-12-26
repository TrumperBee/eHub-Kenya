const express = require('express');
const router = express.Router();
const { admin, adminDb } = require('../services/firebaseAdmin');
const { verifyMarketplaceAdminToken } = require('../middleware/verifyMarketplaceAdminToken');
const {
  sendSellerApprovedEmail,
  sendSellerDeclinedEmail,
  sendMarketplacePayoutSentEmail,
  sendDisputeResolvedEmail,
  getUserEmail,
} = require('../services/emailService');
const { logAction } = require('../services/auditLog');
const { approveSellerApplication } = require('../services/sellerApproval');
const { declineSellerApplication } = require('../services/sellerDecline');
const { sellerCompletedSalePatch } = require('../services/sellerSalesCount');
const {
  normalizeAccountLinkType,
  accountLinkTypeLabel,
  requiresUnlinkAcknowledgment,
} = require('../services/handoverStages');
const {
  getPlatformFeePercent,
  calculateFee,
  getPendingSellerUids,
  getSellerApplication,
  getOrders,
  getPayouts,
  getSoldAccounts,
  getOrderById,
  getOverviewStats,
  timestampMs: toTimestampMs,
} = require('../services/adminData');
const { sendBuyerMessageFromAdmin } = require('../services/adminOrderMessage');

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

// Actor details for the audit trail. Every Control Centre session carries the
// real Firebase uid + email from the verified ID token.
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

/**
 * GET /api/marketplace-admin/me
 * Returns the signed-in marketplace admin profile.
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
 * Shared admin data source — identical payload to GET /api/admin/orders.
 */
router.get('/orders', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getOrders(req.query));
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/payouts/pending
 * Shared admin data source — identical payload to GET /api/admin/payouts.
 */
router.get('/payouts/pending', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getPayouts());
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/overview
 * Shared admin data source — identical payload to GET /api/admin/overview.
 */
router.get('/overview', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getOverviewStats());
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/activity
 * Recent activity feed derived from the shared overview data.
 */
router.get('/activity', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const overview = await getOverviewStats();
    return res.json({
      success: true,
      activity: overview.activity || [],
      platformFeePercent: overview.platformFeePercent,
    });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/sold-accounts
 * Shared admin data source — identical payload to GET /api/admin/sold-accounts.
 */
router.get('/sold-accounts', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getSoldAccounts(req.query));
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/orders/:orderId
 * Full order detail for the Sold Accounts "Open order" action (shared with
 * GET /api/admin/orders/:orderId).
 */
router.get('/orders/:orderId', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const order = await getOrderById(req.params.orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    return res.json({ success: true, order });
  } catch (err) {
    return sendRouteError(req, res, err);
  }
});

/**
 * POST /api/marketplace-admin/orders/:orderId/message-buyer
 * Sold Accounts "Message buyer": Firestore rules only let the buyer/seller or
 * the super admin email write order chat, so marketplace admins message
 * through this backend helper (shared with /api/admin).
 */
router.post('/orders/:orderId/message-buyer', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const actor = auditActor(req);
    const result = await sendBuyerMessageFromAdmin({
      orderId,
      message: req.body?.message,
      actor: { uid: actor.actorUid, email: actor.actorEmail },
    });
    await logAction({
      ...actor,
      action: 'order.messageBuyer',
      targetType: 'order',
      targetId: orderId,
      targetDescription: `Message buyer on order #${shortOrderId(orderId)}`,
      metadata: { messageLength: result.message.length },
    });
    return res.json(result);
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    return sendRouteError(req, res, err);
  }
});

/**
 * GET /api/marketplace-admin/dashboard/overview
 * All data for the Overview tab, from the shared admin data service.
 */
router.get('/dashboard/overview', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getOverviewStats());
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

    const sellerName =
      userData.displayName || application?.desiredSellerName ||
      userData.username || 'Seller';
    await approveSellerApplication({
      uid,
      adminUid: req.marketplaceAdmin.adminId || req.marketplaceAdmin.uid || '',
      sellerName,
      userRef,
      applicationRef: application ? adminDb.doc(`sellerApplications/${uid}`) : null,
      hasApplication: Boolean(application),
      sendWelcome: sendSellerApprovedEmail,
      serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
    });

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

    const email = contact.email || application?.email || userData.email || '';
    const sellerName =
      userData.displayName || application?.desiredSellerName ||
      userData.username || 'there';
    await declineSellerApplication({
      uid,
      reason: reason || '',
      adminUid: req.marketplaceAdmin.adminId || req.marketplaceAdmin.uid || '',
      userRef,
      applicationRef: application ? adminDb.doc(`sellerApplications/${uid}`) : null,
      hasApplication: Boolean(application),
      sendDeclined: ({ uid: declinedUid }) =>
        sendSellerDeclinedEmail({ uid: declinedUid, email, sellerName }),
      serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
    });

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
 * Orders tab with filters, from the shared admin data service.
 */
router.get('/dashboard/orders', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getOrders(req.query));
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

    // Keep the dedicated dispute record in step with the order (same shape as
    // POST /api/escrow/resolve so both admin dashboards leave identical data).
    await adminDb.collection('disputes').doc(orderId).set(
      {
        status: 'resolved',
        resolution: 'refunded',
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
        resolvedById: req.marketplaceAdmin.adminId,
        resolvedByName: req.marketplaceAdmin.name || 'Admin',
        orderStatus: 'refunded',
        escrowStatus: 'refunded',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => console.error(`Dispute record update failed for order ${orderId}:`, err));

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

    // Update order to completed (same fields as escrowController.resolve's
    // release path so payouts, revenue and seller tier counts match).
    const serverStamp = admin.firestore.FieldValue.serverTimestamp();
    await orderRef.update({
      status: 'completed',
      escrowStatus: 'released',
      payoutStatus: order.payoutStatus === 'paid' ? 'paid' : 'payout_pending_admin_manual',
      completedAt: serverStamp,
      disputeStatus: 'resolved',
      disputeResolution: 'seller_favored',
      resolvedAt: serverStamp,
      resolvedBy: req.marketplaceAdmin.adminId,
      updatedAt: serverStamp,
    });

    // Mark listing as sold
    if (order.listingId) {
      await adminDb.collection('listings').doc(order.listingId).update({
        status: 'sold',
        reservedById: admin.firestore.FieldValue.delete(),
        reservedAt: admin.firestore.FieldValue.delete(),
        updatedAt: serverStamp,
      });
    }

    // Increment seller sales counters (totalSales + completedSalesCount)
    if (order.sellerId) {
      await adminDb.collection('users').doc(order.sellerId).update(
        sellerCompletedSalePatch({
          increment: (value) => admin.firestore.FieldValue.increment(value),
          serverTimestamp: () => serverStamp,
        })
      );
    }

    // Keep the dedicated dispute record in step with the order.
    await adminDb.collection('disputes').doc(orderId).set(
      {
        status: 'resolved',
        resolution: 'released_to_seller',
        resolvedAt: new Date().toISOString(),
        resolvedById: req.marketplaceAdmin.adminId,
        resolvedByName: req.marketplaceAdmin.name || 'Admin',
        orderStatus: 'completed',
        escrowStatus: 'released',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => console.error(`Dispute record update failed for order ${orderId}:`, err));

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
 * Pending payouts for Payouts tab, from the shared admin data service.
 */
router.get('/dashboard/payouts', verifyMarketplaceAdminToken, async (req, res, next) => {
  try {
    return res.json(await getPayouts());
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

      const linkType = normalizeAccountLinkType(data.accountLinkType);
      const linkLabel = linkType ? accountLinkTypeLabel(linkType) : '';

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
        accountLinkType: linkType,
        accountLinkTypeLabel: linkLabel,
        linkedElsewhere: requiresUnlinkAcknowledgment(linkType),
        unlinkAcknowledged: data.unlinkAcknowledged === true,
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