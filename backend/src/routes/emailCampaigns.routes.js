// Bulk email campaigns (Marketplace Control Centre + Command Centre).
//
// Mounted at /api/email/campaigns. Every route uses the shared admin token
// verification (marketplaceAdmin custom claim OR the super admin identity) so
// both dashboards can use the same composer, and every write is audited.
//
// Client writes to `emailCampaigns` are denied by firestore.rules; only this
// Admin SDK service creates campaigns, recipient rows and attachments.

const express = require('express');
const router = express.Router();
const { verifyMarketplaceAdminToken } = require('../middleware/verifyMarketplaceAdminToken');
const campaigns = require('../services/emailCampaigns');
const { logAction } = require('../services/auditLog');

function actorFrom(req) {
  const profile = req.marketplaceAdmin || {};
  return {
    uid: profile.uid || profile.adminId || '',
    email: profile.email || '',
    name: profile.displayName || profile.username || profile.email || '',
    username: profile.username || '',
    role: profile.isSuperAdmin ? 'superAdmin' : 'marketplaceAdmin',
  };
}

function respondError(res, err, label) {
  if (err && err.status) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
  console.error(`[${label}] error:`, err?.message, err?.stack);
  return res.status(500).json({ success: false, error: 'Internal server error' });
}

// GET /api/email/campaigns/audience?audience=all|buyers|sellers|seller_applicants
router.get('/audience', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const result = await campaigns.listAudience({ audience: req.query.audience });
    return res.json({ success: true, ...result });
  } catch (err) {
    return respondError(res, err, 'GET /api/email/campaigns/audience');
  }
});

// POST /api/email/campaigns/test - send one rendered preview to a single inbox.
router.post('/test', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const actor = actorFrom(req);
    const result = await campaigns.sendTestCampaign({
      actor,
      to: req.body?.to,
      subject: req.body?.subject,
      body: req.body?.body,
      attachments: req.body?.attachments,
    });
    await logAction({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'email.campaignTestSent',
      targetType: 'email',
      targetId: result.to,
      targetDescription: `Test email "${result.subject}"`,
      metadata: { subject: result.subject, attachments: result.attachments, to: result.to },
      ip: req.ip,
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return respondError(res, err, 'POST /api/email/campaigns/test');
  }
});

// POST /api/email/campaigns - validate + queue a campaign.
router.post('/', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const actor = actorFrom(req);
    const campaign = await campaigns.createCampaign({
      actor,
      subject: req.body?.subject,
      body: req.body?.body,
      audience: req.body?.audience,
      selected: req.body?.selected,
      attachments: req.body?.attachments,
    });
    await logAction({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'email.campaignQueued',
      targetType: 'emailCampaign',
      targetId: campaign.id,
      targetDescription: `Campaign "${campaign.subject}" to ${campaign.recipientCount} recipients`,
      metadata: {
        campaignId: campaign.id,
        audience: campaign.audience,
        recipientCount: campaign.recipientCount,
        attachments: campaign.attachments.map((file) => file.filename),
      },
      ip: req.ip,
    });
    return res.status(201).json({ success: true, campaign });
  } catch (err) {
    return respondError(res, err, 'POST /api/email/campaigns');
  }
});

// GET /api/email/campaigns - campaign history, newest first.
router.get('/', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const list = await campaigns.listCampaigns({ limit: req.query.limit });
    return res.json({ success: true, campaigns: list });
  } catch (err) {
    return respondError(res, err, 'GET /api/email/campaigns');
  }
});

// GET /api/email/campaigns/:id - one campaign plus a recipient sample.
router.get('/:id', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const campaign = await campaigns.getCampaign(req.params.id);
    return res.json({ success: true, campaign });
  } catch (err) {
    return respondError(res, err, 'GET /api/email/campaigns/:id');
  }
});

// POST /api/email/campaigns/:id/cancel - stop a queued/sending campaign.
router.post('/:id/cancel', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const actor = actorFrom(req);
    const campaign = await campaigns.cancelCampaign(req.params.id);
    await logAction({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'email.campaignCancelled',
      targetType: 'emailCampaign',
      targetId: campaign.id,
      targetDescription: `Cancelled campaign "${campaign.subject}"`,
      metadata: {
        campaignId: campaign.id,
        sentCount: campaign.sentCount,
        pendingCount: campaign.pendingCount,
      },
      ip: req.ip,
    });
    return res.json({ success: true, campaign });
  } catch (err) {
    return respondError(res, err, 'POST /api/email/campaigns/:id/cancel');
  }
});

module.exports = router;
