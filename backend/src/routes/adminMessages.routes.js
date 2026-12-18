// POST /api/admin/messages - shared admin -> buyer/seller support message.
//
// Access uses the same Firebase ID-token check as the Marketplace Admin
// Control Centre: either the super admin email or the marketplaceAdmin custom
// claim is accepted, so both dashboards call this one endpoint. The service
// stores the message, notifies the user in-app, sends web push + Resend email,
// rate-limits each admin to 20 messages per hour and this route records the
// audit log entry (who sent what to whom, and when).

const express = require('express');
const router = express.Router();
const { verifyMarketplaceAdminToken } = require('../middleware/verifyMarketplaceAdminToken');
const { sendAdminMessage } = require('../services/adminMessaging');
const { logAction } = require('../services/auditLog');
const { shortOrderId } = require('../services/adminMessagingHelpers');

router.post('/', verifyMarketplaceAdminToken, async (req, res) => {
  try {
    const actorProfile = req.marketplaceAdmin || {};
    const actorUid = actorProfile.uid || actorProfile.adminId || '';
    const actorEmail = actorProfile.email || '';
    const actorRole = actorProfile.isSuperAdmin ? 'superAdmin' : 'marketplaceAdmin';

    const result = await sendAdminMessage({
      actor: { uid: actorUid, email: actorEmail, role: actorRole },
      toUid: req.body?.toUid,
      recipientRole: req.body?.recipientRole,
      orderId: req.body?.orderId,
      body: req.body?.body ?? req.body?.message,
    });

    const orderPart = result.orderId
      ? ` on order #${shortOrderId(result.orderId)}`
      : '';
    await logAction({
      actorUid,
      actorEmail,
      actorRole,
      action: 'admin.messageSent',
      targetType: result.orderId ? 'order' : 'user',
      targetId: result.orderId || result.toUid,
      targetDescription: `Message ${result.recipientRole} ${result.recipientName || result.toUid}${orderPart}`,
      metadata: {
        messageId: result.messageId,
        toUid: result.toUid,
        recipientRole: result.recipientRole,
        recipientName: result.recipientName,
        fromRole: result.fromRole,
        fromName: result.fromName,
        orderId: result.orderId,
        orderShortId: result.orderShortId,
        body: result.body,
        createdAt: result.createdAt,
      },
      ip: req.ip,
    });

    return res.status(201).json(result);
  } catch (err) {
    if (err.status) {
      if (err.status === 429 && err.retryAfterMs) {
        res.set('Retry-After', String(Math.max(1, Math.ceil(err.retryAfterMs / 1000))));
      }
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('[POST /api/admin/messages] error:', err.message, err.stack);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
  // The handler above always responds; this keeps the async route signature
  // explicit for Express 5 error handling.
});

module.exports = router;
