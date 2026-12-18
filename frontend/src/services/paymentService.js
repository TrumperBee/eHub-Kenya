import axios from 'axios';
import { auth } from './firebase';
import { BACKEND_URL } from '../utils/constants';

const api = axios.create({ baseURL: BACKEND_URL });

// ZetuPay (M-Pesa STK Push) — initiate a payment request for a listing.
export const initiateStkPush = async ({ listingId, phone }) => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.post(
    '/api/payment/stk-push',
    { listingId, phone },
    { headers: { Authorization: `Bearer ${idToken}` } }
  );
  return data;
};

// Read the current payment/order status for an order the user participates in.
export const getOrderStatus = async (orderId) => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.get(`/api/payment/order-status/${orderId}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return data;
};

// Backwards-compatible name used by OrderDetailPage — the payment provider
// confirms charges via webhook, so this simply reads the order status.
export const verifyOrderPayment = getOrderStatus;

export const releaseEscrow = async (orderId) => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.post(
    '/api/escrow/release',
    { orderId },
    { headers: { Authorization: `Bearer ${idToken}` } }
  );
  return data;
};

export const revealOrderCredentials = async (orderId) => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.post(
    '/api/escrow/credentials/reveal',
    { orderId },
    { headers: { Authorization: `Bearer ${idToken}` } }
  );
  return data;
};

export const submitDelivery = async (orderId, { accountEmail, accountPassword }) => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.post(
    '/api/escrow/delivery',
    { orderId, accountEmail, accountPassword },
    { headers: { Authorization: `Bearer ${idToken}` } }
  );
  return data;
};

// ---------------------------------------------------------------------------
// WhatsApp-first handover stages
// ---------------------------------------------------------------------------

const postEscrow = async (path, body) => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.post(path, body, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return data;
};

/** Seller: "I have shared the login details" (sent over WhatsApp). */
export const shareLoginDetails = async (orderId) =>
  postEscrow('/api/escrow/handover/share-login', { orderId });

/** Buyer optional stage: "I can log in". */
export const markBuyerLoggedIn = async (orderId) =>
  postEscrow('/api/escrow/handover/buyer-logged-in', { orderId });

/** Buyer optional stage: "I changed the email and password". */
export const markBuyerChangedCredentials = async (orderId) =>
  postEscrow('/api/escrow/handover/buyer-changed-credentials', { orderId });

/** Seller: "Handover done" — starts the buyer's 30-minute check window. */
export const markHandoverDone = async (orderId) =>
  postEscrow('/api/escrow/handover/done', { orderId });

/** Buyer: "Confirm, all good" — completes the order and queues the payout. */
export const confirmHandover = async (orderId) =>
  postEscrow('/api/escrow/handover/confirm', { orderId });

/** Buyer: "Report a problem" with reason, note and up to 3 screenshot URLs. */
export const reportHandoverProblem = async (orderId, { reason, details, screenshots = [] }) =>
  postEscrow('/api/escrow/dispute', {
    orderId,
    reason,
    details,
    screenshots: Array.isArray(screenshots) ? screenshots : [],
  });

/** Seller: reply on a disputed order with a message and optional screenshots. */
export const replyToOrderDispute = async (orderId, { message, screenshots = [] }) =>
  postEscrow('/api/escrow/dispute/reply', {
    orderId,
    message,
    screenshots: Array.isArray(screenshots) ? screenshots : [],
  });

/**
 * Upload dispute screenshots to Cloudflare R2 through the authenticated backend
 * endpoint. Images only (JPEG/PNG/WebP), 5MB each, up to 3 files. Returns the
 * public URLs to attach to the dispute or reply.
 */
export const uploadDisputeEvidence = async (files) => {
  const list = Array.from(files || []);
  if (list.length === 0) return [];
  const idToken = await auth.currentUser.getIdToken();
  const formData = new FormData();
  list.forEach((file) => formData.append('files', file));
  try {
    const { data } = await api.post('/api/upload/dispute-evidence', formData, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return Array.isArray(data?.urls) ? data.urls : [];
  } catch (err) {
    const message =
      err?.response?.data?.error ||
      err?.response?.data?.message ||
      'Screenshot upload failed. Try again or contact admin on WhatsApp.';
    throw new Error(message, { cause: err });
  }
};

export const resolveOrder = async (orderId, resolution, adminNote = '') => {
  const idToken = await auth.currentUser.getIdToken();
  const { data } = await api.post(
    '/api/escrow/resolve',
    { orderId, resolution, adminNote },
    { headers: { Authorization: `Bearer ${idToken}` } }
  );
  return data;
};

const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
const UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

export const uploadListingImages = async (files) => {
  if (!CLOUD_NAME || !UPLOAD_PRESET) {
    throw new Error('Image upload is not configured. Contact the admin to set up Cloudinary.');
  }

  const urls = [];
  for (const file of files) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', UPLOAD_PRESET);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const reason = err.error?.message || `HTTP ${res.status}`;
      throw new Error(`Image upload failed: ${reason}. Make sure the Cloudinary upload preset "${UPLOAD_PRESET}" is set to "Unsigned" in Cloudinary Settings > Upload > Upload presets.`);
    }

    const data = await res.json();
    urls.push(data.secure_url);
  }

  return { urls };
};

export const deleteListingImage = async () => {
  // Cloudinary unsigned uploads can't be deleted via API without a secret.
};
