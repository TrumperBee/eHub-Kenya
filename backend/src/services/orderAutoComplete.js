const { adminDb, admin } = require('./firebaseAdmin');
const { canonicalStatus } = require('./orderStateMachine');
const { verificationStartMs, verificationDeadlineMs, verificationStatusAt } = require('./verificationWindow');
const { buyerWindowReminderDue } = require('./handoverProgress');
const { sellerCompletedSalePatch } = require('./sellerSalesCount');
const { sendPushToUser } = require('./pushService');
const logger = require('../utils/logger');

const AUTO_COMPLETE_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const PAYMENT_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

let autoCompleteTimer = null;
let autoCompleteRunning = false;

const serverTimestamp = () => admin.firestore.FieldValue.serverTimestamp();

const sellerCompletedSaleUpdate = () => sellerCompletedSalePatch({
  increment: (value) => admin.firestore.FieldValue.increment(value),
  serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
});

/**
 * Create in-app notification for a user in both feeds the app reads: the
 * top-level `notifications` collection (bell) and the per-account
 * `users/{uid}/notifications` subcollection.
 */
async function createNotification({ userId, title, message, type, orderId }) {
  try {
    if (!userId) return;
    const createdAt = serverTimestamp();
    const payload = {
      title,
      message,
      type,
      orderId: orderId || null,
      read: false,
      createdAt,
    };
    const results = await Promise.allSettled([
      adminDb.collection('notifications').add({ userId, ...payload }),
      adminDb.collection('users').doc(userId).collection('notifications').add(payload),
    ]);
    results
      .filter((result) => result.status === 'rejected')
      .forEach((result) =>
        logger.warn(`autoComplete notification write failed: ${result.reason?.message || result.reason}`)
      );
  } catch (err) {
    logger.warn(`autoComplete notification write failed: ${err.message}`);
  }
}

/**
 * Auto-complete orders where the 30-minute inspection window has expired.
 * Runs every 5 minutes.
 *
 * Eligibility:
 * - Order status is 'awaiting_seller_delivery' or 'credentials_submitted'
 * - verificationStartedAt exists (seller tapped "Handover done")
 * - verification window has expired (now >= verificationStartedAt + 30 min)
 * - No open dispute
 *
 * Completion releases escrow and queues the payout for admin processing
 * (`payoutStatus: 'payout_pending_admin_manual'`).
 */
async function autoCompleteExpiredVerificationOrders({ nowMs = Date.now(), limit = 100 } = {}) {
  const results = { scanned: 0, completed: 0, failed: 0 };

  // Query orders in awaiting_seller_delivery or credentials_submitted with verification started
  const snap = await adminDb
    .collection('orders')
    .where('status', 'in', ['awaiting_seller_delivery', 'credentials_submitted'])
    .limit(limit)
    .get();

  results.scanned = snap.size;

  for (const doc of snap.docs) {
    const order = { id: doc.id, ...doc.data() };
    
    // Check if verification window has expired
    const vStatus = verificationStatusAt(order, nowMs);
    if (vStatus !== 'expired') {
      continue; // Window not started or still active
    }

    // Check for open dispute
    const disputeStatus = (order.disputeStatus || '').toLowerCase();
    if (disputeStatus === 'open' || disputeStatus === 'under_review') {
      continue; // Dispute open, don't auto-complete
    }

    try {
      await adminDb.runTransaction(async (tx) => {
        const freshSnap = await tx.get(doc.ref);
        if (!freshSnap.exists) return;
        const freshOrder = freshSnap.data();

        // Re-check eligibility inside transaction
        const freshVStatus = verificationStatusAt(freshOrder, nowMs);
        if (freshVStatus !== 'expired') return;

        const freshDisputeStatus = (freshOrder.disputeStatus || '').toLowerCase();
        if (freshDisputeStatus === 'open' || freshDisputeStatus === 'under_review') return;

        const freshCanonicalStatus = canonicalStatus(freshOrder.status);
        if (!['awaiting_seller_delivery', 'credentials_submitted'].includes(freshCanonicalStatus)) return;

        // Auto-complete the order
        tx.update(doc.ref, {
          status: 'completed',
          escrowStatus: 'released',
          payoutStatus: freshOrder.payoutStatus === 'paid' ? 'paid' : 'payout_pending_admin_manual',
          autoCompletedAt: serverTimestamp(),
          autoCompletedBy: 'system-verification-window',
          updatedAt: serverTimestamp(),
        });

        if (freshOrder.listingId) {
          tx.update(adminDb.collection('listings').doc(freshOrder.listingId), {
            status: 'sold',
            reservedById: admin.firestore.FieldValue.delete(),
            reservedAt: admin.firestore.FieldValue.delete(),
            updatedAt: serverTimestamp(),
          });
        }

        if (freshOrder.sellerId) {
          tx.update(
            adminDb.collection('users').doc(freshOrder.sellerId),
            sellerCompletedSaleUpdate()
          );
        }

        results.completed += 1;
      });

      // Send notifications after transaction commits
      const orderSnap = await doc.ref.get();
      const freshOrder = orderSnap.data();

      await Promise.allSettled([
        createNotification({
          userId: freshOrder.buyerId,
          title: 'Order Completed',
          message: `The 30-minute check window for "${freshOrder.listingTitle || 'the listing'}" ended, so the order is now complete and the payout is queued. Contact admin on WhatsApp if you have an issue.`,
          type: 'alert',
          orderId: doc.id,
        }),
        createNotification({
          userId: freshOrder.sellerId,
          title: 'Order Completed',
          message: `Your order for "${freshOrder.listingTitle || 'the listing'}" is complete. Your payout is queued for admin processing.`,
          type: 'payment',
          orderId: doc.id,
        }),
        sendPushToUser(freshOrder.buyerId, {
          title: 'Order Completed',
          body: 'The 30-minute check window ended. Contact admin on WhatsApp if you have an issue.',
          url: `/orders/${doc.id}`,
        }),
        sendPushToUser(freshOrder.sellerId, {
          title: 'Order Completed',
          body: 'Your payout is queued for admin processing.',
          url: '/transfer-room',
        }),
      ]);

    } catch (err) {
      results.failed += 1;
      logger.error(`autoComplete failed for order ${doc.id}: ${err.message}`);
    }
  }

  return results;
}

/**
 * Expire orders stuck in 'pending_payment' for more than 30 minutes.
 * Releases the listing back to 'active'.
 */
async function expirePendingPaymentOrders({ nowMs = Date.now(), limit = 100 } = {}) {
  const results = { scanned: 0, expired: 0, failed: 0 };

  const snap = await adminDb
    .collection('orders')
    .where('status', '==', 'pending_payment')
    .limit(limit)
    .get();

  results.scanned = snap.size;

  for (const doc of snap.docs) {
    const order = { id: doc.id, ...doc.data() };

    // Check if order is older than 30 minutes
    const createdAtMs = order.createdAt?.toMillis?.() ?? new Date(order.createdAt).getTime();
    if (!Number.isFinite(createdAtMs)) continue;

    if (nowMs - createdAtMs < PAYMENT_EXPIRY_MS) {
      continue; // Not expired yet
    }

    try {
      await adminDb.runTransaction(async (tx) => {
        const freshSnap = await tx.get(doc.ref);
        if (!freshSnap.exists) return;
        const freshOrder = freshSnap.data();

        // Re-check
        const freshCreatedAtMs = freshOrder.createdAt?.toMillis?.() ?? new Date(freshOrder.createdAt).getTime();
        if (!Number.isFinite(freshCreatedAtMs) || nowMs - freshCreatedAtMs < PAYMENT_EXPIRY_MS) return;

        if (canonicalStatus(freshOrder.status) !== 'pending_payment') return;

        // Mark as expired and release listing
        tx.update(doc.ref, {
          status: 'expired',
          paymentStatus: 'abandoned',
          escrowStatus: 'none',
          expiredAt: serverTimestamp(),
          expiredReason: 'payment_timeout',
          updatedAt: serverTimestamp(),
        });

        if (freshOrder.listingId) {
          tx.update(adminDb.collection('listings').doc(freshOrder.listingId), {
            status: 'active',
            reservedById: admin.firestore.FieldValue.delete(),
            reservedAt: admin.firestore.FieldValue.delete(),
            updatedAt: serverTimestamp(),
          });
        }

        results.expired += 1;
      });

      // Notify buyer
      const orderSnap = await doc.ref.get();
      const freshOrder = orderSnap.data();

      await Promise.allSettled([
        createNotification({
          userId: freshOrder.buyerId,
          title: 'Order Expired',
          message: `Your order for "${freshOrder.listingTitle || 'the listing'}" has expired. Payment was not completed. The listing is available again.`,
          type: 'order',
          orderId: doc.id,
        }),
        sendPushToUser(freshOrder.buyerId, {
          title: 'Order Expired',
          body: 'Payment was not completed. The listing is available again.',
          url: `/listing/${freshOrder.listingId}`,
        }),
      ]);

    } catch (err) {
      results.failed += 1;
      logger.error(`expirePendingPayment failed for order ${doc.id}: ${err.message}`);
    }
  }

  return results;
}

/**
 * Buyer reminder 10 minutes into the 30-minute check window (started by the
 * seller tapping "Handover done") when the buyer has not confirmed or reported
 * a problem yet. Push + in-app, with the time left before the window closes.
 * Idempotent: `buyerWindowReminderSentAt` is claimed in a transaction.
 */
async function sendBuyerWindowReminders({ nowMs = Date.now(), limit = 100 } = {}) {
  const results = { scanned: 0, reminded: 0, skipped: 0, failed: 0 };

  const snap = await adminDb
    .collection('orders')
    .where('status', 'in', ['awaiting_seller_delivery', 'credentials_submitted'])
    .limit(limit)
    .get();

  results.scanned = snap.size;

  for (const doc of snap.docs) {
    const order = { id: doc.id, ...doc.data() };
    if (!buyerWindowReminderDue(order, nowMs)) {
      results.skipped += 1;
      continue;
    }

    try {
      const claimed = await adminDb.runTransaction(async (tx) => {
        const freshSnap = await tx.get(doc.ref);
        if (!freshSnap.exists) return null;
        const freshOrder = { id: freshSnap.id, ...freshSnap.data() };
        if (!buyerWindowReminderDue(freshOrder, nowMs)) return null;

        tx.update(doc.ref, {
          buyerWindowReminderSentAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return freshOrder;
      });

      if (!claimed) {
        results.skipped += 1;
        continue;
      }

      results.reminded += 1;
      const deadlineMs = verificationDeadlineMs(claimed);
      const remainingMs = deadlineMs != null ? Math.max(0, deadlineMs - nowMs) : 0;
      const minutesLeft = Math.max(1, Math.ceil(remainingMs / 60000));
      const timeLeft = `${minutesLeft} minute${minutesLeft === 1 ? '' : 's'} left`;
      const title = 'Confirm your account handover';

      await Promise.allSettled([
        createNotification({
          userId: claimed.buyerId,
          title,
          message: `You have ${timeLeft} to confirm the account for "${claimed.listingTitle || 'your order'}" works. Tap "Confirm, all good" or report a problem before the window closes.`,
          type: 'order',
          orderId: doc.id,
        }),
        sendPushToUser(claimed.buyerId, {
          title,
          body: `${timeLeft} to confirm your account works or report a problem.`,
          url: `/orders/${doc.id}`,
        }),
      ]);
    } catch (err) {
      results.failed += 1;
      logger.error(`buyer window reminder failed for order ${doc.id}: ${err.message}`);
    }
  }

  return results;
}

/**
 * Main pass: runs auto-complete, buyer window reminders and expiry checks.
 */
async function runAutoCompletePass({ nowMs = Date.now(), limit = 100 } = {}) {
  const [completeResults, expireResults, reminderResults] = await Promise.allSettled([
    autoCompleteExpiredVerificationOrders({ nowMs, limit }),
    expirePendingPaymentOrders({ nowMs, limit }),
    sendBuyerWindowReminders({ nowMs, limit }),
  ]);

  return {
    autoComplete: completeResults.status === 'fulfilled' ? completeResults.value : { error: completeResults.reason?.message },
    expirePending: expireResults.status === 'fulfilled' ? expireResults.value : { error: expireResults.reason?.message },
    buyerReminders: reminderResults.status === 'fulfilled' ? reminderResults.value : { error: reminderResults.reason?.message },
  };
}

/**
 * Start the 5-minute interval scheduler.
 */
function startAutoCompleteScheduler() {
  if (autoCompleteTimer) return autoCompleteTimer;

  const tick = async () => {
    if (autoCompleteRunning) {
      logger.warn('autoComplete pass skipped — previous pass still running');
      return;
    }
    autoCompleteRunning = true;
    try {
      const result = await runAutoCompletePass();
      logger.info(
        `autoComplete pass: verification expired ${result.autoComplete?.completed || 0} orders, ` +
        `payment expired ${result.expirePending?.expired || 0} orders, ` +
        `buyer reminders ${result.buyerReminders?.reminded || 0}`
      );
    } catch (err) {
      logger.error(`autoComplete pass crashed: ${err.message}`);
    } finally {
      autoCompleteRunning = false;
    }
  };

  // Run once at boot
  tick();
  autoCompleteTimer = setInterval(tick, AUTO_COMPLETE_INTERVAL_MS);
  if (typeof autoCompleteTimer.unref === 'function') autoCompleteTimer.unref();
  return autoCompleteTimer;
}

function stopAutoCompleteScheduler() {
  if (autoCompleteTimer) {
    clearInterval(autoCompleteTimer);
    autoCompleteTimer = null;
  }
}

module.exports = {
  AUTO_COMPLETE_INTERVAL_MS,
  PAYMENT_EXPIRY_MS,
  runAutoCompletePass,
  autoCompleteExpiredVerificationOrders,
  expirePendingPaymentOrders,
  sendBuyerWindowReminders,
  startAutoCompleteScheduler,
  stopAutoCompleteScheduler,
};