import axios from 'axios';
import { BACKEND_URL } from '../utils/constants';

const MA_TOKEN_KEY = 'ma_token';

export const getMAToken = () => localStorage.getItem(MA_TOKEN_KEY);
export const setMAToken = (token) => localStorage.setItem(MA_TOKEN_KEY, token);
export const clearMAToken = () => localStorage.removeItem(MA_TOKEN_KEY);

// A revoked marketplace admin is rejected with 401 by the backend on the very
// next request. Clear the stale session and bounce them out of the dashboard.
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = String(error?.config?.url || '');
    const isMarketplaceAdminCall =
      url.includes('/api/marketplace-admin/') &&
      !url.includes('/login') &&
      !url.includes('/session');
    if (error?.response?.status === 401 && isMarketplaceAdminCall) {
      clearMAToken();
      if (
        typeof window !== 'undefined' &&
        window.location.pathname.startsWith('/marketplace-admin/dashboard')
      ) {
        window.location.replace('/marketplace-admin');
      }
    }
    return Promise.reject(error);
  }
);

const authHeaders = () => {
  const token = getMAToken();
  if (!token || token === 'undefined' || token === 'null') {
    throw new Error('Not authenticated');
  }
  return { Authorization: `Bearer ${token}` };
};

export const loginMarketplaceAdmin = async (username, password) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/login`,
    { username, password },
    { headers: { 'Content-Type': 'application/json' } }
  );
  return data;
};

export const createMarketplaceAdminSession = async (idToken) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/session`,
    { idToken },
    { headers: { 'Content-Type': 'application/json' } }
  );
  return data;
};

export const getMAProfile = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/me`,
    { headers: authHeaders() }
  );
  return data;
};

export const changeMAPassword = async (currentPassword, newPassword) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/change-password`,
    { currentPassword, newPassword },
    { headers: authHeaders() }
  );
  return data;
};

// Dashboard endpoints
export const getDashboardOverview = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/overview`,
    { headers: authHeaders() }
  );
  return data;
};

export const getDashboardSellers = async (search) => {
  const params = search ? { search } : {};
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/sellers`,
    { headers: authHeaders(), params }
  );
  return data;
};

export const approveSeller = async (uid) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/approve`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const declineSeller = async (uid, reason) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/decline`,
    { reason },
    { headers: authHeaders() }
  );
  return data;
};

export const suspendSeller = async (uid, reason) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/suspend`,
    { reason },
    { headers: authHeaders() }
  );
  return data;
};

export const reinstateSeller = async (uid) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/sellers/${uid}/reinstate`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const getDashboardOrders = async (status) => {
  const params = status ? { status } : {};
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/orders`,
    { headers: authHeaders(), params }
  );
  return data;
};

export const ruleInFavourOfBuyer = async (orderId) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/orders/${orderId}/rule-buyer`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const ruleInFavourOfSeller = async (orderId) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/orders/${orderId}/rule-seller`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const getDashboardPayouts = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/payouts`,
    { headers: authHeaders() }
  );
  return data;
};

export const markPayoutPaid = async (orderId) => {
  const { data } = await axios.post(
    `${BACKEND_URL}/api/marketplace-admin/payouts/${orderId}/mark-paid`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const getDashboardListings = async (status, search) => {
  const params = {};
  if (status && status !== 'all') params.status = status;
  if (search) params.search = search;
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/dashboard/listings`,
    { headers: authHeaders(), params }
  );
  return data;
};

export const removeListing = async (listingId) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/listings/${listingId}/remove`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const flagListing = async (listingId) => {
  const { data } = await axios.patch(
    `${BACKEND_URL}/api/marketplace-admin/listings/${listingId}/flag`,
    {},
    { headers: authHeaders() }
  );
  return data;
};

export const getNotifications = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/notifications`,
    { headers: authHeaders() }
  );
  return data;
};

// Legacy exports for backward compatibility
export const getPendingSellers = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/sellers/pending`,
    { headers: authHeaders() }
  );
  return data;
};

export const getApprovedSellers = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/sellers/approved`,
    { headers: authHeaders() }
  );
  return data;
};

export const getPendingPayouts = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/payouts/pending`,
    { headers: authHeaders() }
  );
  return data;
};

export const getOrders = async (status) => {
  const params = status ? { status } : {};
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/orders`,
    { headers: authHeaders(), params }
  );
  return data;
};

export const getOverviewStats = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/overview`,
    { headers: authHeaders() }
  );
  return data;
};

export const getRecentActivity = async () => {
  const { data } = await axios.get(
    `${BACKEND_URL}/api/marketplace-admin/activity`,
    { headers: authHeaders() }
  );
  return data;
};