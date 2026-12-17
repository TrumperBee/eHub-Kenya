import axios from 'axios';
import { auth } from './firebase';
import { BACKEND_URL } from '../utils/constants';

// Super Admin Command Center data access. Every call authenticates with the
// signed-in super admin's Firebase ID token and reads through the same
// backend adminData service the Marketplace Admin Control Centre uses.

const authHeaders = async () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  if (!token) throw new Error('Not authenticated');
  return { Authorization: `Bearer ${token}` };
};

export const getAdminOrders = async (filters = {}) => {
  const params = {};
  if (filters.status && filters.status !== 'all') params.status = filters.status;
  if (filters.search) params.search = filters.search;
  if (filters.limit) params.limit = filters.limit;
  const { data } = await axios.get(`${BACKEND_URL}/api/admin/orders`, {
    headers: await authHeaders(),
    params,
  });
  return data;
};

export const getAdminPayouts = async () => {
  const { data } = await axios.get(`${BACKEND_URL}/api/admin/payouts`, {
    headers: await authHeaders(),
  });
  return data;
};

export const getAdminSoldAccounts = async () => {
  const { data } = await axios.get(`${BACKEND_URL}/api/admin/sold-accounts`, {
    headers: await authHeaders(),
  });
  return data;
};

export const getAdminOverview = async () => {
  const { data } = await axios.get(`${BACKEND_URL}/api/admin/overview`, {
    headers: await authHeaders(),
  });
  return data;
};
