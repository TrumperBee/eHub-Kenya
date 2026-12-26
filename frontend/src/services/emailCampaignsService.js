// Bulk email campaign API client shared by the Marketplace Admin Control
// Centre and the super admin Command Centre. Both dashboards authenticate with
// the signed-in Firebase ID token; the backend accepts the marketplaceAdmin
// custom claim or the super admin identity.
import axios from 'axios';
import { auth } from './firebase';
import { BACKEND_URL } from '../utils/constants';

const authHeaders = async () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  if (!token) throw new Error('Not authenticated');
  return { Authorization: `Bearer ${token}` };
};

function unwrapError(err, fallback) {
  const data = err?.response?.data;
  throw new Error(data?.error || data?.message || err?.message || fallback);
}

export const getCampaignAudience = async (audience = 'all') => {
  try {
    const { data } = await axios.get(`${BACKEND_URL}/api/email/campaigns/audience`, {
      params: { audience },
      headers: await authHeaders(),
    });
    return data;
  } catch (err) {
    return unwrapError(err, 'Could not load the audience.');
  }
};

export const sendCampaignTest = async ({ to, subject, body, attachments }) => {
  try {
    const { data } = await axios.post(
      `${BACKEND_URL}/api/email/campaigns/test`,
      { to, subject, body, attachments },
      { headers: await authHeaders() }
    );
    return data;
  } catch (err) {
    return unwrapError(err, 'Could not send the test email.');
  }
};

export const queueCampaign = async ({ subject, body, audience, selected, attachments }) => {
  try {
    const { data } = await axios.post(
      `${BACKEND_URL}/api/email/campaigns`,
      { subject, body, audience, selected, attachments },
      { headers: await authHeaders() }
    );
    return data;
  } catch (err) {
    return unwrapError(err, 'Could not queue the campaign.');
  }
};

export const getCampaigns = async ({ limit = 50 } = {}) => {
  try {
    const { data } = await axios.get(`${BACKEND_URL}/api/email/campaigns`, {
      params: { limit },
      headers: await authHeaders(),
    });
    return data;
  } catch (err) {
    return unwrapError(err, 'Could not load campaign history.');
  }
};

export const getCampaignDetail = async (campaignId) => {
  try {
    const { data } = await axios.get(
      `${BACKEND_URL}/api/email/campaigns/${encodeURIComponent(campaignId)}`,
      { headers: await authHeaders() }
    );
    return data;
  } catch (err) {
    return unwrapError(err, 'Could not load campaign details.');
  }
};

export const cancelCampaign = async (campaignId) => {
  try {
    const { data } = await axios.post(
      `${BACKEND_URL}/api/email/campaigns/${encodeURIComponent(campaignId)}/cancel`,
      {},
      { headers: await authHeaders() }
    );
    return data;
  } catch (err) {
    return unwrapError(err, 'Could not cancel the campaign.');
  }
};
