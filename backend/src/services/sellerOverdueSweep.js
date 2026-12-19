// eHub Kenya — seller overdue login-sharing sweep.
//
// Runs the 1-hour handover reminder, 5-hour overdue reminder and 24-hour
// escalation for paid orders where the seller has still not shared the login
// (`awaiting_seller_delivery` and the `seller_shared_login` stage not reached).
// There is no Cloud Functions deployment in this project, so the sweep runs
// inside the same Node process as the API:
//
//   • once when the backend boots (server.js),
//   • every 15 minutes afterwards (so the 1h reminder and 10-minute buyer
//     window reminder are timely),
//   • on demand via POST /api/admin/run-overdue-check.
//
// IDEMPOTENCY: the order itself is the guard. The reminder writes
// `sellerOverdueReminderSentAt` and the escalation writes
// `sellerOverdueFlaggedAt` inside a Firestore transaction after re-checking the
// policy, so an overlapping pass, a Render restart or a manual admin run can
// never send the same reminder twice or increment the seller's warnings twice.
//
// All notification/email side effects happen AFTER the transaction commits.
// They are best-effort: a failed email or push never rolls back the flag.

const { adminDb, admin } = require('./firebaseAdmin');
const { sendPushToUser } = require('./pushService');
const {
  sendSellerOverdueReminderEmail,
  sendSellerOverdueFlaggedEmail,
  sendSellerSuspendedEmail,
} = require('./emailService');
const {
  MAX_WARNINGS,
  overdueStage,
  loginReminderDue,
  nextSellerState,
} = require('../utils/overduePolicy');
const logger = require('../utils/logger');

const SWEEP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const SWEEP_QUERY_LIMIT = 300;

let sweepTimer = null;
let sweepRunning = false;

const serverTimestamp = () => admin.firestore.FieldValue.serverTimestamp();

/**
 * In-app notification. The app's notification bell reads the top-level
 * `notifications` collection, while the per-user `users/{uid}/notifications`
 * feed is the documented per-account store. Both are written so the alert is
 * visible immediately and stays attached to the account.
 */
async function writeSellerNotification({ userId, title, message, orderId }) {
  if (!userId) return;
  const createdAt = serverTimestamp();
  const results = await Promise.allSettled([
    adminDb.collection('notifications').add({
      userId,
      title,
      message,
      type: 'order',
      orderId: orderId || null,
      read: false,
      createdAt,
    }),
    adminDb.collection('users').doc(userId).collection('notifications').add({
      title,
      message,
      type: 'order',
      orderId: orderId || null,
      read: false,
      createdAt,
    }),
  ]);
  results
    .filter((result) => result.status === 'rejected')
    .forEach((result) => logger.warn(`overdue notification write failed: ${result.reason?.message || result.reason}`));
}

/** Claim the one-and-only 1h handover reminder for an order. */
async function claimHandoverReminder(orderRef, nowMs) {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return null;

    const order = { id: snap.id, ...snap.data() };
    if (!loginReminderDue(order, nowMs)) return null;

    tx.update(orderRef, {
      sellerHandoverReminderSentAt: serverTimestamp(),
      sellerHandoverReminderHours: 1,
      updatedAt: serverTimestamp(),
    });

    return { order };
  });
}

async function sendHandoverReminderSideEffects(order) {
  await Promise.allSettled([
    sendPushToUser(order.sellerId, {
      title: 'Share the login details now',
      body: 'The buyer paid over an hour ago and is still waiting for the login. Tap "I have shared the login details" once sent.',
      url: `/orders/${order.id}`,
    }),
    writeSellerNotification({
      userId: order.sellerId,
      title: 'Share the login details',
      message: `Your order for "${order.listingTitle || 'your listing'}" was paid over an hour ago and the login details have not been shared yet. Share them now and tap "I have shared the login details".`,
      orderId: order.id,
    }),
  ]);
}

/** Claim the one-and-only 5h reminder for an order. */
async function claimReminder(orderRef, nowMs) {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return null;

    const order = { id: snap.id, ...snap.data() };
    if (overdueStage(order, nowMs) !== 'reminder') return null;

    let sellerSuspended = false;
    if (order.sellerId) {
      const userSnap = await tx.get(adminDb.collection('users').doc(order.sellerId));
      sellerSuspended = userSnap.exists && userSnap.data().suspended === true;
    }

    tx.update(orderRef, {
      sellerOverdueReminderSentAt: serverTimestamp(),
      sellerOverdueReminderHours: 5,
      sellerHandoverReminderSentAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { order, sellerSuspended };
  });
}

/**
 * Claim the 24h escalation for an order and update the seller's warning count
 * in the same transaction. The order is re-read and re-decided inside the
 * transaction so a concurrent submit/refund/flag makes this a no-op.
 */
async function claimFlag(orderRef, nowMs) {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return null;

    const order = { id: snap.id, ...snap.data() };
    if (overdueStage(order, nowMs) !== 'flag') return null;

    const userRef = order.sellerId ? adminDb.collection('users').doc(order.sellerId) : null;
    const userSnap = userRef ? await tx.get(userRef) : null;
    const userData = userSnap && userSnap.exists ? userSnap.data() : {};
    const wasSuspended = userData.suspended === true;
    const state = nextSellerState(userData, { maxWarnings: MAX_WARNINGS });

    tx.update(orderRef, {
      sellerOverdueFlaggedAt: serverTimestamp(),
      sellerOverdueHours: 24,
      sellerHandoverReminderSentAt: serverTimestamp(),
      sellerWarningCount: state.warningCount,
      sellerSuspended: state.suspended,
      updatedAt: serverTimestamp(),
    });

    if (userSnap && userSnap.exists) {
      const userUpdate = {
        // Absolute value (not increment) so concurrent runs converge instead of
        // drifting past the threshold.
        warnings: state.warningCount,
        suspended: state.suspended,
        updatedAt: serverTimestamp(),
      };
      if (state.newlySuspended) {
        userUpdate.suspendedAt = serverTimestamp();
        userUpdate.suspensionReason = 'repeated_failure_to_deliver';
      }
      tx.update(userRef, userUpdate);
    }

    return { order, ...state, wasSuspended };
  });
}

async function sendReminderSideEffects(order) {
  await Promise.allSettled([
    sendPushToUser(order.sellerId, {
      title: 'Reminder: share the login details',
      body: 'You have a paid order waiting for the login details. Share them now to avoid account restrictions.',
      url: `/orders/${order.id}`,
    }),
    writeSellerNotification({
      userId: order.sellerId,
      title: 'Login Details Still Required',
      message: `Your order for "${order.listingTitle || 'your listing'}" was paid over 5 hours ago. Share the login details with the buyer now to avoid account restrictions.`,
      orderId: order.id,
    }),
    sendSellerOverdueReminderEmail(order),
  ]);
}

async function sendFlagSideEffects({ order, warningCount, suspended, newlySuspended, wasSuspended }) {
  // A seller who was already suspended has been told; don't spam them again.
  if (wasSuspended) return;

  const tasks = [
    sendPushToUser(order.sellerId, {
      title: 'Your account has been flagged',
      body: 'Your account has been flagged for failing to deliver. Continued violations will result in a ban.',
      url: `/orders/${order.id}`,
    }),
    writeSellerNotification({
      userId: order.sellerId,
      title: 'Account Flagged — Delivery Overdue',
      message: `Warning ${warningCount} of ${MAX_WARNINGS}: your account has been flagged for failing to share the login details. Continued violations will result in a ban.`,
      orderId: order.id,
    }),
    sendSellerOverdueFlaggedEmail(order, { warningCount, maxWarnings: MAX_WARNINGS }),
  ];

  if (newlySuspended || suspended) {
    tasks.push(
      writeSellerNotification({
        userId: order.sellerId,
        title: 'Seller Account Suspended',
        message:
          'Your eHub Market seller account has been suspended due to repeated failure to deliver. You cannot create new listings.',
        orderId: order.id,
      }),
      sendSellerSuspendedEmail(order)
    );
  }

  await Promise.allSettled(tasks);
}

/**
 * One full pass over open orders. Safe to call concurrently: the per-order
 * transactions decide whether each action still applies.
 *
 * @returns {Promise<{scanned:number,loginReminders:number,reminders:number,flagged:number,suspended:number,skipped:number,failed:number}>}
 */
async function runOverdueSellerCheck({ nowMs = Date.now(), limit = SWEEP_QUERY_LIMIT } = {}) {
  const results = {
    scanned: 0,
    loginReminders: 0,
    reminders: 0,
    flagged: 0,
    suspended: 0,
    skipped: 0,
    failed: 0,
  };

  const snap = await adminDb
    .collection('orders')
    .where('status', '==', 'awaiting_seller_delivery')
    .limit(limit)
    .get();

  results.scanned = snap.size;

  for (const doc of snap.docs) {
    const order = { id: doc.id, ...doc.data() };
    const stage = overdueStage(order, nowMs);
    const handoverDue = loginReminderDue(order, nowMs);

    if (stage === 'none' && !handoverDue) {
      results.skipped += 1;
      continue;
    }

    try {
      if (handoverDue && stage === 'none') {
        const claimed = await claimHandoverReminder(doc.ref, nowMs);
        if (!claimed) {
          results.skipped += 1;
          continue;
        }
        results.loginReminders += 1;
        await sendHandoverReminderSideEffects(claimed.order);
        continue;
      }

      if (stage === 'reminder') {
        const claimed = await claimReminder(doc.ref, nowMs);
        if (!claimed) {
          results.skipped += 1;
          continue;
        }
        results.reminders += 1;
        if (!claimed.sellerSuspended) {
          await sendReminderSideEffects(claimed.order);
        }
        continue;
      }

      const claimed = await claimFlag(doc.ref, nowMs);
      if (!claimed) {
        results.skipped += 1;
        continue;
      }
      results.flagged += 1;
      if (claimed.suspended) results.suspended += 1;
      await sendFlagSideEffects(claimed);
    } catch (err) {
      results.failed += 1;
      logger.error(`overdue sweep failed for order ${doc.id}: ${err.message}`);
    }
  }

  return results;
}

/**
 * Boot-time run plus a 15-minute interval. `unref()` keeps the timer from
 * holding the process open during shutdown/tests.
 */
function startOverdueSellerScheduler() {
  if (sweepTimer) return sweepTimer;

  const tick = async () => {
    if (sweepRunning) {
      logger.warn('overdue seller sweep skipped — previous pass still running');
      return;
    }
    sweepRunning = true;
    try {
      const result = await runOverdueSellerCheck();
      logger.info(
        `overdue seller sweep: scanned ${result.scanned}, 1h ${result.loginReminders}, ` +
        `5h ${result.reminders}, flagged ${result.flagged}, suspended ${result.suspended}, failed ${result.failed}`
      );
    } catch (err) {
      logger.error(`overdue seller sweep crashed: ${err.message}`);
    } finally {
      sweepRunning = false;
    }
  };

  // Run once at boot so a Render restart never delays overdue alerts.
  tick();
  sweepTimer = setInterval(tick, SWEEP_INTERVAL_MS);
  if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
  return sweepTimer;
}

function stopOverdueSellerScheduler() {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
}

module.exports = {
  SWEEP_INTERVAL_MS,
  runOverdueSellerCheck,
  startOverdueSellerScheduler,
  stopOverdueSellerScheduler,
};
