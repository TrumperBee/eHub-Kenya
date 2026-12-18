import axios from 'axios';
import { signOut } from 'firebase/auth';
import { auth } from './firebase';
import { BACKEND_URL } from '../utils/constants';

export const MA_SIGN_IN_PATH = '/marketplace-admin';

export const redirectToMarketplaceAdminSignIn = () => {
  if (typeof window === 'undefined') return;
  if (window.location.pathname !== MA_SIGN_IN_PATH) {
    window.location.replace(MA_SIGN_IN_PATH);
  }
};

// A revoked marketplace admin (or a regular account that lost the claim) is
// rejected with 401/403 by the backend. Sign the Firebase session out and send
// them back to the sign-in page instead of leaving a dead dashboard session.
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = String(error?.config?.url || '');
    const status = error?.response?.status;
    const isMarketplaceAdminCall = url.includes('/api/marketplace-admin/');
    if ((status === 401 || status === 403) && isMarketplaceAdminCall) {
      Promise.resolve(signOut(auth))
        .catch(() => {})
        .finally(redirectToMarketplaceAdminSignIn);
    }
    return Promise.reject(error);
  }
);

// Every Control Centre request authenticates with the signed-in eHub Market
// account's Firebase ID token. There is no separate admin token or password.
const authHeaders = async () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  if (!token) throw new Error('Not authenticated');
  return { Authorization: `Bearer ${token}` };
};

export const getMAProfile = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/me`,
    { headers: await authHeaders() }
  );
  return data;
};

// Dashboard endpoints
export const getDashboardOverview = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/overview`,
    { headers: await authHeaders() }
  );
  return data;
};

export const getDashboardSellers = async (search) => {
  const params = search ? { search } : {};
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/sellers`,
    { headers: await authHeaders(), params }
  );
  return data;
};

export const approveSeller = async (uid) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/approve`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const declineSeller = async (uid, reason) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/decline`,
    { reason },
    { headers: await authHeaders() }
  );
  return data;
};

export const suspendSeller = async (uid, reason) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/suspend`,
    { reason },
    { headers: await authHeaders() }
  );
  return data;
};

export const reinstateSeller = async (uid) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/reinstate`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const getDashboardOrders = async (status) => {
  const params = status ? { status } : {};
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/orders`,
    { headers: await authHeaders(), params }
  );
  return data;
};

export const ruleInFavourOfBuyer = async (orderId) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/orders/${orderId}/rule-buyer`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const ruleInFavourOfSeller = async (orderId) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/orders/${orderId}/rule-seller`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const getDashboardPayouts = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/payouts`,
    { headers: await authHeaders() }
  );
  return data;
};

export const markPayoutPaid = async (orderId) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/payouts/${orderId}/mark-paid`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const getDashboardListings = async (status, search) => {
  const params = {};
  if (status && status !== 'all') params.status = status;
  if (search) params.search = search;
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/listings`,
    { headers: await authHeaders(), params }
  );
  return data;
};

export const removeListing = async (listingId) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/listings/${listingId}/remove`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const flagListing = async (listingId) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/listings/${listingId}/flag`,
    {},
    { headers: await authHeaders() }
  );
  return data;
};

export const getNotifications = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/notifications`,
    { headers: await authHeaders() }
  );
  return data;
};

// Legacy exports for backward compatibility
export const getPendingSellers = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/sellers/pending`,
    { headers: await authHeaders() }
  );
  return data;
};

export const getApprovedSellers = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/sellers/approved`,
    { headers: await authHeaders() }
  );
  return data;
};

export const getPendingPayouts = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/payouts/pending`,
    { headers: await authHeaders() }
  );
  return data;
};

export const getOrders = async (status) => {
  const params = status ? { status } : {};
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/orders`,
    { headers: await authHeaders(), params }
  );
  return data;
};

export const getOverviewStats = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/overview`,
    { headers: await authHeaders() }
  );
  return data;
};

// Sold Accounts tab - shared admin data source (identical payload to
// GET /api/admin/sold-accounts).
export const getSoldAccounts = async (filters = {}) => {
  const params = {};
  if (filters.filter && filters.filter !== 'all') params.filter = filters.filter;
  if (filters.search) params.search = filters.search;
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/sold-accounts`,
    { headers: await authHeaders(), params }
  );
  return data;
};

export const getMAOrderDetail = async (orderId) => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/orders/${encodeURIComponent(orderId)}`,
    { headers: await authHeaders() }
  );
  return data;
};

export const sendMABuyerMessage = async (orderId, message) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/orders/${encodeURIComponent(orderId)}/message-buyer`,
    { message },
    { headers: await authHeaders() }
  );
  return data;
};

// Shared admin -> buyer/seller support message. The Control Centre and the
// Super Admin Command Center post to the same endpoint with the same token.
export { sendAdminMessage } from './adminMessagingService';

export const getRecentActivity = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/activity`,
    { headers: await authHeaders() }
  );
  return data;
};
