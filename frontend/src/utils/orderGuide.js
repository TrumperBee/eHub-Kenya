// Contextual guidance shown on the buyer and seller order views.
//
// This file is the single source of truth for the short guidance per order /
// handover stage. Wording must stay accurate to what the backend actually
// writes (payment confirmed / funds held / payout pending manual admin
// processing — there is no automated money movement).
import {
  hasHandoverDone,
  hasReachedStage,
  MAX_DISPUTE_EVIDENCE,
} from './handover.js';

export const GUIDE_TONES = {
  pending: 'pending',
  paid: 'paid',
  waiting: 'waiting',
  received: 'received',
  dispute: 'dispute',
  complete: 'complete',
  refunded: 'refunded',
  cancelled: 'cancelled',
};

// Accurate payout status for completed/refunded orders.
export function payoutLabelFor(order = {}) {
  if (order.escrowStatus === 'refunded' || order.status === 'refunded') return 'Refunded';
  if (order.status === 'completed') return 'Released — payout pending';
  if (order.escrowStatus === 'held') return 'Held';
  return 'Pending';
}

// ---------------------------------------------------------------------------
// BUYER
// ---------------------------------------------------------------------------

export function buyerGuide(order = {}) {
  // A payment that was actually completed but whose status never advanced is
  // resolved to the paid presentation — "PAYMENT PENDING" must only ever show
  // for orders where paymentStatus !== 'paid' AND status === 'pending_payment'.
  const status =
    order.status === 'pending_payment' && (order.paymentStatus === 'paid' || isPaid(order))
      ? 'awaiting_seller_delivery'
      : order.status;

  switch (status) {
    case 'pending_payment':
      return {
        tone: GUIDE_TONES.pending,
        title: 'PAYMENT PENDING',
        whatHappened: 'Your order has been created, but payment has not been completed.',
        next: 'Complete your payment through M-Pesa to continue.',
        whoActs: 'You',
        ctaLabel: 'Continue to Pay',
      };

    case 'payment_confirmed':
    case 'awaiting_seller_delivery':
      return {
        tone: GUIDE_TONES.paid,
        title: 'WAITING FOR LOGIN DETAILS',
        paymentConfirmedBadge: 'PAYMENT CONFIRMED',
        whatHappened: 'Your payment is confirmed and held securely in escrow. The seller has been notified. Chat with the seller on WhatsApp to start the handover.',
        next: 'Wait for the seller to share the login details. If Konami asks for a code, the seller receives it by email and sends it to you.',
        whoActs: 'Seller',
        ctaLabel: 'Chat with Seller on WhatsApp',
      };

    case 'in_transfer':
    case 'credentials_submitted':
      if (hasHandoverDone(order)) {
        return {
          tone: GUIDE_TONES.received,
          title: 'CHECK THE ACCOUNT NOW',
          whatHappened: 'The seller marked the handover done. Check the account now. You have 30 minutes to confirm or report a problem.',
          next: 'Tap "Confirm, all good" to complete the order and release payment, or "Report a problem" with your evidence.',
          whoActs: 'You',
          ctaLabel: 'Confirm, all good',
        };
      }
      return {
        tone: GUIDE_TONES.received,
        title: 'LOGIN DETAILS SHARED',
        whatHappened: 'The seller has shared the login details. Log in, change the email and password, and tell the seller when you are done.',
        next: 'If Konami asks for a code, the seller receives it by email and sends it to you. Tell the seller once you have changed the email and password so they can tap "Handover done".',
        whoActs: 'You',
        ctaLabel: 'I can log in',
      };

    case 'disputed':
      return {
        tone: GUIDE_TONES.dispute,
        title: 'DISPUTE UNDER REVIEW',
        whatHappened: `Your report was sent to eHub support with your reason, note and up to ${MAX_DISPUTE_EVIDENCE} screenshots.`,
        next: 'Payment is on hold while admin reviews the evidence. You can add messages below — they are part of the case.',
        whoActs: 'eHub support',
        ctaLabel: 'Add evidence below',
      };

    case 'completed':
      return {
        tone: GUIDE_TONES.complete,
        title: 'ORDER COMPLETED',
        whatHappened: 'The handover is complete. The payment has been released to the seller.',
        next: 'Leave a review for the seller.',
        whoActs: 'You',
        ctaLabel: 'Leave a Review',
      };

    case 'refunded':
      return {
        tone: GUIDE_TONES.refunded,
        title: 'ORDER REFUNDED',
        whatHappened: 'The dispute was resolved in your favour.',
        next: 'Your refund is being processed back to your payment method.',
        whoActs: 'eHub support',
        ctaLabel: 'Check your payment method shortly',
      };

    case 'cancelled':
      return {
        tone: GUIDE_TONES.cancelled,
        title: 'ORDER CANCELLED',
        whatHappened: 'No payment was completed for this order.',
        next: 'You can make a fresh purchase anytime.',
        whoActs: 'You',
        ctaLabel: 'Browse listings',
      };

    default:
      return {
        tone: GUIDE_TONES.pending,
        title: (order.status || 'order').toUpperCase(),
        whatHappened: 'Check the order details below.',
        next: 'Follow the next step shown in this order.',
        whoActs: isPaid(order) ? 'Seller' : 'You',
        ctaLabel: 'Open this order',
      };
  }
}

// ---------------------------------------------------------------------------
// SELLER
// ---------------------------------------------------------------------------

export function sellerGuide(order = {}) {
  const status = order.status;
  switch (status) {
    case 'payment_confirmed':
    case 'awaiting_seller_delivery':
      return {
        tone: GUIDE_TONES.paid,
        title: 'PAYMENT RECEIVED',
        statusLabel: 'SHARE THE LOGIN DETAILS',
        paymentConfirmedBadge: 'PAYMENT CONFIRMED',
        whatHappened: 'The buyer paid for your listing. The order is locked and the payment is held securely in escrow.',
        next: 'Chat with the buyer on WhatsApp and share the login details within 5 hours. If Konami emails you a code, send it when the buyer asks. Tap "I have shared the login details" once sent.',
        whoActs: 'You',
        ctaLabel: 'Chat with Buyer on WhatsApp',
      };

    case 'in_transfer':
    case 'credentials_submitted':
      if (hasHandoverDone(order)) {
        return {
          tone: GUIDE_TONES.waiting,
          title: 'HANDOVER DONE — BUYER CHECKING',
          statusLabel: '30-MINUTE CHECK WINDOW',
          whatHappened: 'You marked the handover done. The buyer now has 30 minutes to check the account, confirm it is all good, or report a problem.',
          next: 'If the buyer confirms — or the 30-minute window ends — the order completes and your payout is queued for admin. Reply on this order page if the buyer reports a problem.',
          whoActs: 'Buyer',
          ctaLabel: 'Wait for confirmation',
        };
      }
      return {
        tone: GUIDE_TONES.waiting,
        title: 'LOGIN DETAILS SHARED',
        statusLabel: 'WAITING FOR BUYER',
        whatHappened: 'You have shared the login details for this order.',
        next: 'Send the Konami code when the buyer asks. Once the buyer has changed the email and password, tap "Handover done".',
        whoActs: 'Buyer',
        ctaLabel: 'Handover done',
      };

    case 'disputed':
      return {
        tone: GUIDE_TONES.dispute,
        title: 'PAYMENT ON HOLD — ADMIN REVIEW',
        statusLabel: 'DISPUTE OPEN',
        whatHappened: 'The buyer reported a problem. Your payout is frozen in escrow while admin reviews the case.',
        next: 'Reply on this order page with your side and any screenshots. No release happens until admin resolves the dispute.',
        whoActs: 'eHub support',
        ctaLabel: 'Reply with evidence below',
      };

    case 'completed':
      return {
        tone: GUIDE_TONES.complete,
        title: 'SALE COMPLETE',
        statusLabel: 'SALE COMPLETE',
        whatHappened: 'The handover is complete. Escrow has been released.',
        next: `Payout status: ${payoutLabelFor(order)}. Admin sends the payout to your registered payout phone. Payout is only marked released once admin confirms it was sent.`,
        whoActs: 'eHub support',
        ctaLabel: 'Review your order',
      };

    case 'refunded':
      return {
        tone: GUIDE_TONES.refunded,
        title: 'ORDER REFUNDED',
        statusLabel: 'ORDER REFUNDED',
        whatHappened: 'The dispute was resolved in the buyer’s favour.',
        next: 'No payout will be issued for this order.',
        whoActs: 'eHub support',
        ctaLabel: 'Order is closed',
      };

    case 'cancelled':
      return {
        tone: GUIDE_TONES.cancelled,
        title: 'ORDER CANCELLED',
        whatHappened: 'The buyer did not complete payment.',
        next: 'This order is closed. Your listing is unaffected.',
        whoActs: 'No one',
        ctaLabel: 'Back to your orders',
      };

    case 'pending_payment':
      return {
        tone: GUIDE_TONES.pending,
        title: 'AWAITING BUYER PAYMENT',
        statusLabel: 'AWAITING PAYMENT',
        whatHappened: 'A buyer created an order but has not paid yet.',
        next: 'You will be notified as soon as payment is confirmed.',
        whoActs: 'Buyer',
        ctaLabel: 'Wait for payment',
      };

    default:
      return {
        tone: GUIDE_TONES.pending,
        title: (order.status || 'order').toUpperCase(),
        whatHappened: 'Check the order details below.',
        next: 'Follow the next step shown in this order.',
        whoActs: isPaid(order) ? 'You' : 'Buyer',
        ctaLabel: 'Open this order',
      };
  }
}

function isPaid(order) {
  const status = order.status;
  return (
    ['payment_confirmed', 'awaiting_seller_delivery', 'in_transfer', 'credentials_submitted', 'disputed', 'completed'].includes(
      status
    ) || hasReachedStage(order, 'payment_confirmed')
  );
}
