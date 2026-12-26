const express = require('express');
const router = express.Router();
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const emailController = require('../controllers/emailController');
const emailCampaignsRoutes = require('./emailCampaigns.routes');
const { adminDb } = require('../services/firebaseAdmin');
const { verifyUnsubscribeToken } = require('../services/emailCampaignHelpers');

const VALID_UID = /^[A-Za-z0-9]{1,128}$/;

router.post('/test', verifyFirebaseToken, emailController.sendTest);

// Bulk email composer + campaign history (shared by both admin dashboards).
router.use('/campaigns', emailCampaignsRoutes);

function page(title, message) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title} | eHub Market</title></head><body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#F4F5F7;padding:32px 16px;"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:14px;padding:28px;text-align:center;"><div style="font-weight:800;font-size:20px;color:#001450;margin-bottom:14px;">eHub <span style="color:#003BFF;">Market</span></div><h1 style="font-size:18px;color:#001450;margin:0 0 10px;">${title}</h1><p style="font-size:14px;color:#4B5563;line-height:1.6;margin:0;">${message}</p></div></body></html>`;
}

/**
 * Apply an unsubscribe token. Marks both the public user document and the
 * private contact document so campaign sends skip the address immediately and
 * transaction emails that honour opt-out flags know about it.
 */
async function applyUnsubscribe(uid, token) {
  if (!VALID_UID.test(uid || '') || !verifyUnsubscribeToken(uid, token)) {
    return { ok: false, status: 400, title: 'Invalid unsubscribe link', message: 'This link is invalid or has already been changed. Please use the link from the most recent email.' };
  }
  const userRef = adminDb.doc(`users/${uid}`);
  const contactRef = adminDb.doc(`users/${uid}/private/contact`);
  try {
    await userRef.update({ emailOptOut: true, emailOptOutAt: new Date().toISOString() });
  } catch {
    // Profile may be missing; the private contact flag below is still written.
  }
  await contactRef.set({ emailOptOut: true, emailOptOutAt: new Date().toISOString() }, { merge: true }).catch(() => {});
  return { ok: true, status: 200, title: 'You are unsubscribed', message: 'You will no longer receive bulk emails from eHub Market. Order and account emails will still be delivered.' };
}

// GET: clicked from an email client.
router.get('/unsubscribe', async (req, res) => {
  const uid = String(req.query.uid || '').trim();
  const token = String(req.query.token || '').trim();
  const result = await applyUnsubscribe(uid, token);
  res.status(result.status).type('html').send(page(result.title, result.message));
});

// POST: one-click List-Unsubscribe (RFC 8058) and form fallback.
router.post('/unsubscribe', async (req, res) => {
  const uid = String(req.body?.uid || req.query.uid || '').trim();
  const token = String(req.body?.token || req.query.token || '').trim();
  const result = await applyUnsubscribe(uid, token);
  if (req.accepts('html')) {
    return res.status(result.status).type('html').send(page(result.title, result.message));
  }
  return res.status(result.status).json({ success: result.ok, message: result.message });
});

module.exports = router;
