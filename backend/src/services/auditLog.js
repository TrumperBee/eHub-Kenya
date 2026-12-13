// Append-only audit trail for privileged marketplace actions.
//
// SECURITY: this collection is written exclusively through the Admin SDK.
// firestore.rules denies every client write, so a browser cannot forge,
// rewrite or delete an entry. Reads are limited to the super admin and to
// users holding the marketplaceAdmin claim.
//
// Logging is best-effort: a failed audit write must never reverse or fail the
// action it records. The failure is surfaced in the server logs instead.
const { admin, adminDb } = require('./firebaseAdmin');

/**
 * Writes one audit log entry.
 *
 * @param {object} entry
 * @param {string} entry.actorUid        Firebase uid (or legacy admin id) of the actor.
 * @param {string} entry.actorEmail      Actor email (or legacy username).
 * @param {string} entry.actorRole       'superAdmin' | 'marketplaceAdmin'
 * @param {string} entry.action          Dotted action name, e.g. 'seller.approved'.
 * @param {string} entry.targetType      'seller' | 'listing' | 'order' | 'payout' | 'admin'
 * @param {string} entry.targetId        uid / listingId / orderId affected.
 * @param {string} entry.targetDescription Human readable target summary.
 * @param {object} entry.metadata        Extra context (reason, amount, ...).
 * @param {string} entry.ip              Caller IP from req.ip.
 */
async function logAction({
  actorUid,
  actorEmail,
  actorRole,
  action,
  targetType,
  targetId,
  targetDescription,
  metadata,
  ip,
} = {}) {
  try {
    await adminDb.collection('auditLogs').add({
      actorUid: actorUid || '',
      actorEmail: actorEmail || '',
      actorRole: actorRole || 'marketplaceAdmin',
      action: action || 'unknown',
      targetType: targetType || '',
      targetId: targetId || '',
      targetDescription: targetDescription || '',
      metadata: metadata || {},
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      ip: ip || 'unknown',
    });
  } catch (err) {
    console.error('Failed to write audit log:', err.message);
  }
}

module.exports = { logAction };
