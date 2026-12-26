// Bulk email campaigns: audience resolution, campaign storage, test sends and
// the in-process queue that delivers through Resend within the per-second rate
// and the daily quota.
//
// Collections:
//   emailCampaigns/{id}                    campaign summary + counters
//   emailCampaigns/{id}/recipients/{uid}   one doc per recipient (pending/sent/failed/skipped)
//   emailCampaigns/{id}/attachments/att-N  base64 attachment content (one doc each)
//   emailCampaignStats/{YYYY-MM-DD}        UTC-day send counter for the daily cap
//
// Client writes are denied by firestore.rules; only this Admin SDK service
// writes these documents and every route is admin-claim protected.

const { admin, adminDb } = require('./firebaseAdmin');
const { sendEmail } = require('./emailService');
const { getPendingSellerUids } = require('./adminData');
const {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  normalizeAudience,
  matchesAudience,
  isOptedOut,
  replaceTokens,
  validateCampaignInput,
  renderCampaignHtml,
  renderCampaignText,
  parsePositiveInt,
  nextUtcMidnightMs,
  utcDayKey,
  computeSendBatch,
  signUnsubscribeToken,
} = require('./emailCampaignHelpers');
const logger = require('../utils/logger');

const WORKER_TICK_MS = 1000;
const CAMPAIGN_RECIPIENT_LIMIT = 5000;

let workerTimer = null;
let workerRunning = false;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function ratePerSecond() {
  return parsePositiveInt(process.env.RESEND_RATE_PER_SECOND, 2, { min: 1, max: 10 });
}

function dailyLimit() {
  return parsePositiveInt(process.env.RESEND_DAILY_LIMIT, 100, { min: 1, max: 500000 });
}

function publicBaseUrl() {
  return String(
    process.env.BACKEND_PUBLIC_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      'https://ehub-kenya.onrender.com'
  ).replace(/\/+$/, '');
}

function unsubscribeUrlFor(uid) {
  const token = signUnsubscribeToken(uid);
  return `${publicBaseUrl()}/api/email/unsubscribe?uid=${encodeURIComponent(uid)}&token=${token}`;
}

function unsubscribeHeadersFor(uid) {
  const url = unsubscribeUrlFor(uid);
  return {
    'List-Unsubscribe': `<${url}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

function millisOf(value) {
  if (value == null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function isoOf(value) {
  const ms = millisOf(value);
  return ms == null ? null : new Date(ms).toISOString();
}

async function getPrivateContact(uid) {
  try {
    const snap = await adminDb.doc(`users/${uid}/private/contact`).get();
    return snap.exists ? snap.data() || {} : {};
  } catch {
    return {};
  }
}

/**
 * Resolve the audience list for the composer. Includes opted-out users (marked
 * optedOut: true) so the UI can show them disabled; sends always exclude them.
 */
async function listAudience({ audience = 'all' } = {}) {
  const key = normalizeAudience(audience);
  const [usersSnap, pendingUids] = await Promise.all([
    adminDb.collection('users').get(),
    key === 'seller_applicants' ? getPendingSellerUids().catch(() => []) : Promise.resolve([]),
  ]);
  const pendingSet = new Set(Array.isArray(pendingUids) ? pendingUids : []);

  const contacts = await Promise.all(
    usersSnap.docs.map((doc) => getPrivateContact(doc.id))
  );

  const entries = usersSnap.docs.map((doc, index) => {
    const user = doc.data() || {};
    const contact = contacts[index] || {};
    const name =
      user.displayName || user.username || user.desiredSellerName || '';
    return {
      uid: doc.id,
      name,
      username: user.username || '',
      email: String(contact.email || user.email || '').trim(),
      role: user.role || 'buyer',
      sellerApproved: user.sellerApproved === true,
      sellerStatus: user.sellerStatus || '',
      pendingApplicant: pendingSet.has(doc.id),
      optedOut: isOptedOut(user, contact),
    };
  });

  const matched = entries.filter(
    (entry) => entry.email && matchesAudience(entry, key)
  );
  matched.sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));

  return {
    audience: key,
    recipients: matched,
    total: matched.length,
    eligible: matched.filter((entry) => !entry.optedOut).length,
    optedOut: matched.filter((entry) => entry.optedOut).length,
  };
}

async function resolveSelected(selected) {
  if (!Array.isArray(selected) || selected.length === 0) return [];
  const seen = new Set();
  const results = [];
  for (const item of selected) {
    const uid = String(item?.uid || '').trim();
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    const snap = await adminDb.doc(`users/${uid}`).get().catch(() => null);
    if (!snap || !snap.exists) continue;
    const user = snap.data() || {};
    const contact = await getPrivateContact(uid);
    const email = String(contact.email || user.email || '').trim();
    if (!email) continue;
    const requestedEmail = String(item?.email || '').trim().toLowerCase();
    if (requestedEmail && requestedEmail !== email.toLowerCase()) continue;
    if (isOptedOut(user, contact)) continue;
    results.push({
      uid,
      email,
      name: user.displayName || user.username || '',
      username: user.username || '',
    });
  }
  return results;
}

async function resolveRecipients({ audience, selected }) {
  if (Array.isArray(selected) && selected.length > 0) {
    return { mode: 'selected', recipients: await resolveSelected(selected), audience: 'selected' };
  }
  const key = normalizeAudience(audience);
  const { recipients } = await listAudience({ audience: key });
  return {
    mode: 'audience',
    audience: key,
    recipients: recipients
      .filter((entry) => !entry.optedOut)
      .map((entry) => ({
        uid: entry.uid,
        email: entry.email,
        name: entry.name,
        username: entry.username,
      })),
  };
}

function serializeCampaign(id, data = {}) {
  return {
    id,
    subject: data.subject || '',
    body: data.body || '',
    audience: data.audience || 'all',
    status: data.status || 'queued',
    recipientCount: Number(data.recipientCount) || 0,
    pendingCount: Number(data.pendingCount) || 0,
    sentCount: Number(data.sentCount) || 0,
    failedCount: Number(data.failedCount) || 0,
    skippedCount: Number(data.skippedCount) || 0,
    optedOutExcluded: Number(data.optedOutExcluded) || 0,
    attachments: Array.isArray(data.attachments) ? data.attachments : [],
    createdByEmail: data.createdByEmail || '',
    createdByName: data.createdByName || '',
    createdAt: isoOf(data.createdAt),
    updatedAt: isoOf(data.updatedAt),
    startedAt: isoOf(data.startedAt),
    completedAt: isoOf(data.completedAt),
    pausedReason: data.pausedReason || '',
    nextAttemptAt: isoOf(data.nextAttemptAt),
    lastError: data.lastError || '',
    cancelledAt: isoOf(data.cancelledAt),
  };
}

async function createCampaign({ actor = {}, subject, body, audience = 'all', selected, attachments } = {}) {
  if (!actor?.uid) throw httpError(401, 'Admin access required');
  const checked = validateCampaignInput({ subject, body, attachments });
  if (!checked.ok) throw httpError(400, checked.error);
  const { subject: cleanSubject, body: cleanBody, attachments: cleanAttachments } = checked.value;

  const { recipients, audience: resolvedAudience, mode } = await resolveRecipients({
    audience,
    selected,
  });
  if (!recipients.length) {
    throw httpError(
      400,
      'No eligible recipients. Everyone matching this audience has opted out, has no email, or was not selected.'
    );
  }
  if (recipients.length > CAMPAIGN_RECIPIENT_LIMIT) {
    throw httpError(400, `A campaign can target at most ${CAMPAIGN_RECIPIENT_LIMIT} recipients at once.`);
  }

  const now = new Date().toISOString();
  const campaignRef = adminDb.collection('emailCampaigns').doc();
  const campaignId = campaignRef.id;
  const attachmentMeta = cleanAttachments.map(({ filename, contentType, size }) => ({
    filename,
    contentType,
    size,
  }));

  const campaignData = {
    subject: cleanSubject,
    body: cleanBody,
    audience: mode === 'selected' ? 'selected' : resolvedAudience,
    selectionMode: mode,
    selectedCount: mode === 'selected' ? recipients.length : 0,
    status: 'queued',
    recipientCount: recipients.length,
    pendingCount: recipients.length,
    sentCount: 0,
    failedCount: 0,
    skippedCount: 0,
    optedOutExcluded: 0,
    attachments: attachmentMeta,
    createdBy: actor.uid,
    createdByEmail: actor.email || '',
    createdByName: actor.name || '',
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
    pausedReason: '',
    nextAttemptAt: null,
    lastError: '',
  };

  // 1. Campaign + attachment content first, then recipients. A crash before
  //    recipients are written leaves an empty queued campaign, never a send to
  //    the wrong list.
  await campaignRef.set(campaignData);

  for (let index = 0; index < cleanAttachments.length; index += 1) {
    const attachment = cleanAttachments[index];
    await campaignRef.collection('attachments').doc(`att-${index}`).set(attachment);
  }

  // Recipients are written in chunks of 400 (Firestore batch limit is 500).
  const recipientsRef = campaignRef.collection('recipients');
  try {
    for (let start = 0; start < recipients.length; start += 400) {
      const chunk = recipients.slice(start, start + 400);
      await Promise.all(
        chunk.map(async (recipient) => {
          const id = recipient.uid || recipient.email.toLowerCase().replace(/[^a-z0-9]/g, '_');
          await recipientsRef.doc(id).set({
            uid: recipient.uid || '',
            email: recipient.email,
            name: recipient.name || '',
            username: recipient.username || '',
            status: 'pending',
            error: '',
            createdAt: now,
            sentAt: null,
          });
        })
      );
    }
  } catch (err) {
    await campaignRef
      .update({ status: 'failed', lastError: `Could not queue recipients: ${err.message}`, updatedAt: new Date().toISOString() })
      .catch(() => {});
    throw err;
  }

  return serializeCampaign(campaignId, campaignData);
}

async function listCampaigns({ limit = 50 } = {}) {
  const capped = parsePositiveInt(limit, 50, { min: 1, max: 100 });
  const snap = await adminDb
    .collection('emailCampaigns')
    .orderBy('createdAt', 'desc')
    .limit(capped)
    .get();
  return snap.docs.map((doc) => serializeCampaign(doc.id, doc.data() || {}));
}

async function getCampaign(campaignId) {
  const id = String(campaignId || '').trim();
  if (!id) throw httpError(400, 'Campaign id is required');
  const snap = await adminDb.collection('emailCampaigns').doc(id).get();
  if (!snap.exists) throw httpError(404, 'Campaign not found');
  const campaign = serializeCampaign(snap.id, snap.data() || {});

  const recipientsSnap = await adminDb
    .collection('emailCampaigns')
    .doc(id)
    .collection('recipients')
    .limit(250)
    .get();
  campaign.recipientSample = recipientsSnap.docs.map((doc) => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      email: data.email || '',
      name: data.name || '',
      status: data.status || 'pending',
      error: data.error || '',
      sentAt: isoOf(data.sentAt),
    };
  });
  return campaign;
}

async function cancelCampaign(campaignId) {
  const id = String(campaignId || '').trim();
  if (!id) throw httpError(400, 'Campaign id is required');
  const ref = adminDb.collection('emailCampaigns').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw httpError(404, 'Campaign not found');
  const data = snap.data() || {};
  if (['completed', 'failed', 'cancelled'].includes(data.status)) {
    throw httpError(400, 'This campaign has already finished');
  }
  await ref.update({
    status: 'cancelled',
    pausedReason: '',
    nextAttemptAt: null,
    cancelledAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return serializeCampaign(id, { ...data, status: 'cancelled', cancelledAt: new Date().toISOString() });
}

function attachmentPayloads(attachmentDocs) {
  return attachmentDocs.map((data) => ({
    filename: data.filename,
    contentType: data.contentType,
    content: Buffer.from(String(data.contentBase64 || ''), 'base64'),
  }));
}

async function sendTestCampaign({ actor = {}, to, subject, body, attachments } = {}) {
  const checked = validateCampaignInput({ subject, body, attachments });
  if (!checked.ok) throw httpError(400, checked.error);
  const targetEmail = String(to || actor.email || '').trim();
  if (!targetEmail) throw httpError(400, 'A test recipient email is required');
  const { subject: cleanSubject, body: cleanBody, attachments: cleanAttachments } = checked.value;

  const recipient = {
    uid: actor.uid || '',
    name: actor.name || actor.displayName || 'Admin',
    email: targetEmail,
    username: actor.username || '',
  };
  const unsubscribeUrl = recipient.uid ? unsubscribeUrlFor(recipient.uid) : '';
  const renderedSubject = `[TEST] ${replaceTokens(cleanSubject, recipient)}`;
  const html = renderCampaignHtml({ body: cleanBody, recipient, unsubscribeUrl });
  const text = renderCampaignText({ body: cleanBody, recipient, unsubscribeUrl });
  const result = await sendEmail(targetEmail, renderedSubject, html, {
    text,
    attachments: cleanAttachments.length ? attachmentPayloads(cleanAttachments) : undefined,
    headers: recipient.uid ? unsubscribeHeadersFor(recipient.uid) : undefined,
  });
  if (result.status === 'not_configured') {
    throw httpError(503, 'RESEND_API_KEY is not set on this server');
  }
  return {
    to: targetEmail,
    subject: renderedSubject,
    attachments: cleanAttachments.length,
    status: result.status || 'sent',
  };
}

async function readDailyCount(dayKey) {
  try {
    const snap = await adminDb.doc(`emailCampaignStats/${dayKey}`).get();
    return snap.exists ? Number(snap.data().sentCount) || 0 : 0;
  } catch {
    return 0;
  }
}

async function bumpDailyCount(dayKey, amount = 1) {
  const ref = adminDb.doc(`emailCampaignStats/${dayKey}`);
  try {
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? Number(snap.data().sentCount) || 0 : 0;
      tx.set(ref, {
        dayKey,
        sentCount: current + amount,
        updatedAt: new Date().toISOString(),
      });
    });
  } catch (err) {
    logger.warn(`email campaign daily counter update failed: ${err.message}`);
  }
}

function campaignIsTerminal(status) {
  return ['completed', 'failed', 'cancelled'].includes(status);
}

/**
 * One queue tick: sends at most RESEND_RATE_PER_SECOND emails (and never more
 * than the remaining daily quota) for the oldest active campaign.
 */
async function processEmailCampaignQueue({ nowMs = Date.now() } = {}) {
  const now = Number(nowMs) || Date.now();
  const rate = ratePerSecond();
  const limit = dailyLimit();
  const dayKey = utcDayKey(now);
  const sentToday = await readDailyCount(dayKey);
  const dailyRemaining = Math.max(0, limit - sentToday);

  const campaignsSnap = await adminDb
    .collection('emailCampaigns')
    .where('status', 'in', ['queued', 'sending', 'paused'])
    .limit(20)
    .get();

  const campaigns = campaignsSnap.docs
    .map((doc) => ({ id: doc.id, ref: doc.ref, data: doc.data() || {} }))
    .sort((a, b) => String(a.data.createdAt || '').localeCompare(String(b.data.createdAt || '')));

  const active = campaigns.find((campaign) => {
    const nextAt = millisOf(campaign.data.nextAttemptAt);
    return nextAt == null || nextAt <= now;
  });
  if (!active) return { processed: 0, status: 'idle' };

  const campaignRef = active.ref;
  const campaign = active.data;
  const campaignId = active.id;

  const pendingCount = Number(campaign.pendingCount) || 0;
  if (pendingCount <= 0) {
    await campaignRef
      .update({
        status: 'completed',
        completedAt: campaign.completedAt || new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      })
      .catch(() => {});
    return { processed: 0, status: 'completed', campaignId };
  }

  if (dailyRemaining <= 0) {
    await campaignRef
      .update({
        status: 'paused',
        pausedReason: 'daily_limit',
        nextAttemptAt: nextUtcMidnightMs(now),
        updatedAt: new Date(now).toISOString(),
      })
      .catch(() => {});
    return { processed: 0, status: 'paused', reason: 'daily_limit', campaignId };
  }

  const pendingSnap = await campaignRef
    .collection('recipients')
    .where('status', '==', 'pending')
    .limit(rate)
    .get();

  if (pendingSnap.empty) {
    await campaignRef
      .update({
        status: 'completed',
        pendingCount: 0,
        completedAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      })
      .catch(() => {});
    return { processed: 0, status: 'completed', campaignId };
  }

  const batch = computeSendBatch({
    pendingCount: pendingSnap.size,
    dailyRemaining,
    ratePerSecond: rate,
  });

  const attachmentSnap = await campaignRef.collection('attachments').get();
  const attachmentDocs = attachmentSnap.docs
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((doc) => doc.data() || {})
    .filter((doc) => doc.filename && doc.contentBase64);
  const attachments = attachmentPayloads(attachmentDocs);

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let pausedReason = '';
  let processed = 0;

  if (!campaign.startedAt) {
    await campaignRef
      .update({ status: 'sending', startedAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), pausedReason: '' })
      .catch(() => {});
  }

  for (const recipientDoc of pendingSnap.docs.slice(0, batch.count)) {
    const recipient = recipientDoc.data() || {};
    const uid = recipient.uid || recipientDoc.id;
    processed += 1;

    try {
      const [userSnap, contact] = await Promise.all([
        adminDb.doc(`users/${uid}`).get().catch(() => null),
        getPrivateContact(uid),
      ]);
      const userData = userSnap && userSnap.exists ? userSnap.data() || {} : {};
      if (isOptedOut(userData, contact)) {
        skipped += 1;
        await recipientDoc.ref.update({
          status: 'skipped',
          error: 'opted_out',
          sentAt: null,
        });
        continue;
      }

      const data = {
        name: recipient.name || userData.displayName || userData.username || '',
        email: recipient.email,
        username: recipient.username || userData.username || '',
      };
      const unsubscribeUrl = unsubscribeUrlFor(uid);
      const renderedSubject = replaceTokens(campaign.subject || '', data);
      const html = renderCampaignHtml({ body: campaign.body || '', recipient: data, unsubscribeUrl });
      const text = renderCampaignText({ body: campaign.body || '', recipient: data, unsubscribeUrl });

      const result = await sendEmail(recipient.email, renderedSubject, html, {
        text,
        attachments: attachments.length ? attachments : undefined,
        headers: unsubscribeHeadersFor(uid),
      });
      if (result.status === 'not_configured') {
        pausedReason = 'not_configured';
        processed -= 1;
        break;
      }
      sent += 1;
      await recipientDoc.ref.update({
        status: 'sent',
        error: '',
        sentAt: new Date().toISOString(),
      });
    } catch (err) {
      failed += 1;
      const message = String(err?.message || 'Send failed').slice(0, 240);
      await recipientDoc.ref
        .update({ status: 'failed', error: message, sentAt: null })
        .catch(() => {});
    }
  }

  const decrement = sent + failed + skipped;
  const newPending = Math.max(0, pendingCount - decrement);
  const updates = {
    sentCount: (Number(campaign.sentCount) || 0) + sent,
    failedCount: (Number(campaign.failedCount) || 0) + failed,
    skippedCount: (Number(campaign.skippedCount) || 0) + skipped,
    pendingCount: newPending,
    updatedAt: new Date(now).toISOString(),
  };

  if (pausedReason) {
    updates.status = 'paused';
    updates.pausedReason = pausedReason;
    updates.nextAttemptAt = now + 15 * 60 * 1000;
    updates.lastError = pausedReason === 'not_configured' ? 'RESEND_API_KEY is not set on this server' : pausedReason;
  } else if (newPending <= 0) {
    updates.status = 'completed';
    updates.completedAt = new Date(now).toISOString();
    updates.pausedReason = '';
    updates.nextAttemptAt = null;
  } else {
    updates.status = 'sending';
    updates.pausedReason = '';
  }
  await campaignRef.update(updates);
  if (sent > 0) await bumpDailyCount(dayKey, sent);

  return {
    processed: sent + failed + skipped,
    sent,
    failed,
    skipped,
    remaining: newPending,
    status: updates.status,
    campaignId,
    ...(pausedReason ? { pausedReason } : {}),
  };
}

/** Runs every second while the server is up; safe to call when idle. */
function startEmailCampaignWorker() {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      await processEmailCampaignQueue();
    } catch (err) {
      logger.warn(`email campaign worker tick failed: ${err.message}`);
    } finally {
      workerRunning = false;
    }
  }, WORKER_TICK_MS);
  if (typeof workerTimer.unref === 'function') workerTimer.unref();
  return workerTimer;
}

function stopEmailCampaignWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
}

module.exports = {
  WORKER_TICK_MS,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  httpError,
  listAudience,
  createCampaign,
  listCampaigns,
  getCampaign,
  cancelCampaign,
  sendTestCampaign,
  processEmailCampaignQueue,
  startEmailCampaignWorker,
  stopEmailCampaignWorker,
  unsubscribeUrlFor,
  _internal: { ratePerSecond, dailyLimit, resolveRecipients },
};
