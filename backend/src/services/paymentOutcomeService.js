const { admin, adminDb } = require('./firebaseAdmin');
const { assertValidTransition } = require('./orderStateMachine');
const { sendSellerPaymentReceivedEmail } = require('./emailService');
const { sendPushToUser } = require('./pushService');

/**
 * Resolve the buyer/seller contact numbers to snapshot onto the order. They
 * are written only when payment succeeds so the two parties can reach each
 * other on WhatsApp during the handover — never while payment is pending.
 * Called inside the payment-success transaction (reads only).
 */
async function loadHandoverContacts(tx, current) {
  const sellerContactRef = current.sellerId
    ? adminDb.doc(`users/${current.sellerId}/private/contact`)
    : null;
  const buyerContactRef = current.buyerId
    ? adminDb.doc(`users/${current.buyerId}/private/contact`)
    : null;
  const sellerSnap = sellerContactRef ? await tx.get(sellerContactRef) : null;
  const buyerSnap = buyerContactRef ? await tx.get(buyerContactRef) : null;
  const sellerContact = sellerSnap && sellerSnap.exists ? sellerSnap.data() : {};
  const buyerContact = buyerSnap && buyerSnap.exists ? buyerSnap.data() : {};

  const sellerPhone =
    sellerContact.phoneNumber ||
    sellerContact.sellerWhatsapp ||
    sellerContact.whatsappNumber ||
    current.sellerPhone ||
    '';
  const sellerWhatsapp =
    sellerContact.whatsappNumber ||
    sellerContact.sellerWhatsapp ||
    sellerContact.phoneNumber ||
    current.sellerWhatsapp ||
    '';
  const buyerPaymentPhone = current.buyerPhone || current.phone || current.paymentPhone || '';
  const buyerPhone =
    buyerContact.whatsappNumber ||
    buyerContact.phoneNumber ||
    buyerPaymentPhone;
  const buyerWhatsapp =
    buyerContact.whatsappNumber ||
    buyerContact.phoneNumber ||
    current.buyerWhatsapp ||
    buyerPaymentPhone;

  return { sellerPhone, sellerWhatsapp, buyerPhone, buyerWhatsapp };
}

/** Handover starts at payment_confirmed when the payment succeeds. */
function paymentConfirmedStagePatch(current, now) {
  const existing = current.handoverStages && typeof current.handoverStages === 'object'
    ? { ...current.handoverStages }
    : {};
  if (!existing.payment_confirmed || !existing.payment_confirmed.at) {
    existing.payment_confirmed = {
      at: now,
      by: current.buyerId || '',
      role: 'buyer',
      name: current.buyerDisplayName || 'Buyer',
    };
  }
  return {
    handoverStage: current.handoverStage || 'payment_confirmed',
    handoverStages: existing,
  };
}

/**
 * Shared payment outcome processing for ZetuPay orders. Used by the webhook,
 * the client status endpoint, and the background sweep, so every path applies
 * exactly the same transitions and side effects.
 */

async function createNotification({ userId, title, message, type, orderId }) {
  try {
    if (!userId) return;
    await adminDb.collection('notifications').add({
      userId,
      title,
      message,
      type,
      orderId: orderId || null,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error('ZetuPay notification error:', err.message);
  }
}

// Fire-and-forget public counter bump. The background reconciler recomputes
// these from source-of-truth on its next pass, so a failure here is harmless.
function bumpStats() {
  return adminDb
    .doc('stats/global')
    .set(
      {
        totalSalesCompleted: admin.firestore.FieldValue.increment(1),
        transactionsProcessed: admin.firestore.FieldValue.increment(1),
      },
      { merge: true }
    )
    .catch((err) => console.error('ZetuPay stats increment failed:', err.message));
}

/**
 * Release a reservation back to 'active', but only when the listing is still
 * reserved by the same buyer — never clobber a newer reservation.
 */
async function releaseReservation(listingId, buyerId) {
  if (!listingId) return;
  const listingRef = adminDb.doc(`listings/${listingId}`);
  const snap = await listingRef.get();
  if (!snap.exists) return;

  const listing = snap.data();
  const reservedBy = listing.reservedById || listing.reservedBy;
  if (listing.status !== 'reserved' || (buyerId && reservedBy && reservedBy !== buyerId)) return;

  await listingRef.update({
    status: 'active',
    reservedById: admin.firestore.FieldValue.delete(),
    reservedBy: admin.firestore.FieldValue.delete(),
    reservedAt: admin.firestore.FieldValue.delete(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/**
 * Internal: transition a paid order pending_payment -> awaiting_seller_delivery.
 * Idempotent via a Firestore transaction (a repeated webhook is a no-op).
 * The amount and reference are checked against the stored order before the
 * order is fulfilled.
 */
async function processSuccessfulPayment(orderId, event = {}) {
  if (!orderId) return { orderId, processed: false, reason: 'missing_order' };
  const orderRef = adminDb.doc(`orders/${orderId}`);
  const data = event.data || event;

  const paidAmount = Number(event.amount ?? data.amount);
  const reference = event.reference ?? data.reference;

  let outcome = 'not_pending';
  let state = null;

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) {
      outcome = 'not_found';
      return;
    }

    const current = snap.data();
    if (current.status !== 'pending_payment') {
      // Already handled, cancelled, or failed — a retried webhook is a no-op.
      outcome = 'not_pending';
      return;
    }

    if (reference && String(reference) !== String(orderId)) {
      outcome = 'reference_mismatch';
      return;
    }

    if (Number.isFinite(paidAmount) && Math.round(paidAmount) !== Math.round(Number(current.amount))) {
      outcome = 'amount_mismatch';
      return;
    }

    assertValidTransition(current.status, 'awaiting_seller_delivery');

    const transactionId =
      event.waveTransactionId ||
      data.waveTransactionId ||
      current.zetupayWaveTransactionId ||
      event.transactionId ||
      data.transactionId ||
      current.zetupayReference ||
      null;
    const receipt =
      event.receiptNumber ||
      data.receiptNumber ||
      event.mpesaReceiptNumber ||
      data.mpesaReceiptNumber ||
      null;
    const paymentKey = event.paymentKey || data.paymentKey || current.zetupayPaymentKey || null;
    const contacts = await loadHandoverContacts(tx, current);
    const now = admin.firestore.Timestamp.now();

    tx.update(orderRef, {
      status: 'awaiting_seller_delivery',
      paymentStatus: 'paid',
      escrowStatus: 'held',
      paidAt: now,
      ...paymentConfirmedStagePatch(current, now),
      ...contacts,
      paidAmount: Number.isFinite(paidAmount) ? paidAmount : null,
      zetupayTransactionId: transactionId != null ? String(transactionId) : null,
      zetupayPaymentKey: paymentKey,
      zetupayWaveTransactionId: transactionId != null ? String(transactionId) : null,
      paymentTransactionId: transactionId != null ? String(transactionId) : null,
      mpesaReceiptNumber: receipt != null ? String(receipt) : null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    state = { ...current, id: orderId };
    outcome = 'processed';
  });

  if (outcome !== 'processed') {
    if (outcome === 'amount_mismatch' || outcome === 'reference_mismatch') {
      console.error(
        `ZetuPay webhook rejected (${outcome}) for order ${orderId}: ` +
        `paid=${paidAmount}, reference=${reference}`
      );
    }
    return { orderId, processed: false, reason: outcome };
  }

  if (state.listingId) {
    await adminDb
      .doc(`listings/${state.listingId}`)
      .update({
        status: 'sold',
        soldAt: admin.firestore.FieldValue.serverTimestamp(),
        soldTo: state.buyerId || null,
        reservedById: admin.firestore.FieldValue.delete(),
        reservedBy: admin.firestore.FieldValue.delete(),
        reservedAt: admin.firestore.FieldValue.delete(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
      .catch((err) => console.error('ZetuPay: mark listing sold failed:', err.message));
  }

  // Fire-and-forget side effects.
  createNotification({
    userId: state.buyerId,
    title: 'Payment Confirmed',
    message: `Your payment for "${state.listingTitle || 'the listing'}" was successful. Chat with the seller on WhatsApp to start the handover.`,
    type: 'payment',
    orderId,
  });
  createNotification({
    userId: state.sellerId,
    title: 'New Sale — Share the Login',
    message: `The buyer has paid for "${state.listingTitle || 'your listing'}". Chat with the buyer on WhatsApp and share the login details to start the handover.`,
    type: 'order',
    orderId,
  });
  bumpStats();

  // Trusted event: the payment transaction committed. Notify the seller that
  // they must start the handover. Idempotent and non-throwing.
  await sendSellerPaymentReceivedEmail({ ...state, id: orderId });

  // Web Push (closed-tab alerts). Never throws, so payment flow is unaffected.
  await sendPushToUser(state.sellerId, {
    title: 'New Sale',
    body: `${state.listingTitle || 'Your listing'} sold for KES ${state.amount}. Chat with the buyer on WhatsApp to start the handover.`,
    url: '/transfer-room',
  });
  await sendPushToUser(state.buyerId, {
    title: 'Payment Confirmed',
    body: 'Your payment was received. Chat with the seller on WhatsApp to start the handover.',
    url: `/orders/${orderId}`,
  });

  return { orderId, processed: true };
}

/**
 * Internal: mark a pending order payment_failed and release its reservation.
 * Skips orders that are no longer pending_payment.
 */
async function processFailedPayment(orderId, event = {}) {
  if (!orderId) return { orderId, processed: false };
  const orderRef = adminDb.doc(`orders/${orderId}`);

  let state = null;
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return;

    const current = snap.data();
    if (current.status !== 'pending_payment') return;

    tx.update(orderRef, {
      status: 'payment_failed',
      paymentStatus: 'failed',
      failureReason: event.reason || event.resultDesc || event.message || 'Payment was not completed',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    state = { ...current, id: orderId };
  });

  if (!state) return { orderId, processed: false };

  if (state.listingId) {
    await releaseReservation(state.listingId, state.buyerId).catch((err) =>
      console.error('ZetuPay: release listing failed:', err.message)
    );
  }

  createNotification({
    userId: state.buyerId,
    title: 'Payment Failed — no money deducted',
    message: `Your payment for "${state.listingTitle || 'the listing'}" was not completed and no money was deducted. You can try again.`,
    type: 'payment',
    orderId,
  });

  return { orderId, processed: true };
}

module.exports = {
  processSuccessfulPayment,
  processFailedPayment,
  releaseReservation,
  createNotification,
  loadHandoverContacts,
  paymentConfirmedStagePatch,
};
