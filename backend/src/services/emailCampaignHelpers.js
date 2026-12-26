// Pure helpers for the bulk email campaign composer + queue.
// Firestore-free, network-free and clock-free so every rule here is
// unit-testable with Node's built-in test runner.

const crypto = require('crypto');

const MAX_ATTACHMENTS = 2;
const MAX_ATTACHMENT_BYTES = 700 * 1024; // 700 KB per file (fits a Firestore doc as base64)
const MIN_SUBJECT = 3;
const MAX_SUBJECT = 150;
const MIN_BODY = 10;
const MAX_BODY = 8000;

const ALLOWED_ATTACHMENT_TYPES = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
};

const AUDIENCES = [
  { id: 'all', label: 'All users with an email' },
  { id: 'buyers', label: 'Buyers (not sellers)' },
  { id: 'sellers', label: 'Approved sellers' },
  { id: 'seller_applicants', label: 'Pending seller applicants' },
];

const SITE_URL = 'https://www.ehubmarket.me';
const TOKEN_NAMES = ['name', 'firstName', 'email', 'username', 'siteUrl'];

// emoji detection: pictographs + flags. Built without literal emoji so this
// file stays emoji-free too.
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

function containsEmoji(value) {
  return EMOJI_RE.test(String(value || ''));
}

function normalizeAudience(value) {
  const key = String(value || 'all').trim().toLowerCase();
  return AUDIENCES.some((entry) => entry.id === key) ? key : 'all';
}

function matchesAudience(person = {}, audience = 'all') {
  const key = normalizeAudience(audience);
  if (key === 'buyers') {
    return person.sellerApproved !== true && person.role !== 'seller';
  }
  if (key === 'sellers') {
    return person.sellerApproved === true || person.role === 'seller';
  }
  if (key === 'seller_applicants') {
    return person.pendingApplicant === true || person.sellerStatus === 'pending';
  }
  return true;
}

/** A user has opted out if any of the documented flags is true. */
function isOptedOut(user = {}, contact = {}) {
  const flags = [user, contact];
  return flags.some(
    (source) =>
      source &&
      (source.emailOptOut === true ||
        source.marketingOptOut === true ||
        source.emailUnsubscribed === true ||
        source.unsubscribed === true)
  );
}

function recipientName(person = {}) {
  const name = String(
    person.name || person.displayName || person.desiredSellerName || person.username || ''
  ).trim();
  return name || 'there';
}

function firstNameOf(name) {
  const clean = String(name || '').trim();
  if (!clean || clean.toLowerCase() === 'there') return 'there';
  return clean.split(/\s+/)[0];
}

/**
 * Replace supported {{tokens}} in a subject/body template. Unknown tokens are
 * left untouched so the composer preview shows a typo instead of hiding it.
 */
function replaceTokens(template, data = {}) {
  const name = recipientName(data);
  const map = {
    name,
    firstname: firstNameOf(name),
    email: String(data.email || '').trim(),
    username: String(data.username || '').trim(),
    siteurl: SITE_URL,
  };
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, rawKey) => {
    const key = String(rawKey).toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : match;
  });
}

function attachmentExtension(filename) {
  const match = /\.([a-z0-9]+)$/i.exec(String(filename || '').trim());
  return match ? `.${match[1].toLowerCase()}` : '';
}

function decodeBase64Size(contentBase64) {
  const raw = String(contentBase64 || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return { ok: false, error: 'Attachment content is not valid base64.' };
  if (raw.length % 4 !== 0) return { ok: false, error: 'Attachment content is not valid base64.' };
  const buffer = Buffer.from(raw, 'base64');
  return { ok: true, buffer, size: buffer.length, cleanBase64: raw };
}

function validateAttachments(attachments) {
  if (attachments == null) return { ok: true, attachments: [] };
  if (!Array.isArray(attachments)) return { ok: false, error: 'Attachments must be a list.' };
  if (attachments.length > MAX_ATTACHMENTS) {
    return { ok: false, error: `You can attach at most ${MAX_ATTACHMENTS} files.` };
  }
  const cleaned = [];
  for (const item of attachments) {
    const filename = String(item?.filename || '').trim();
    if (!filename || filename.length > 120) {
      return { ok: false, error: 'Each attachment needs a file name (max 120 characters).' };
    }
    if (/[\\/]/.test(filename) || filename.startsWith('.')) {
      return { ok: false, error: 'Attachment file names cannot contain paths.' };
    }
    if (containsEmoji(filename)) {
      return { ok: false, error: 'Emojis are not allowed in attachment names.' };
    }
    const contentType = String(item?.contentType || '').trim().toLowerCase();
    const allowedExts = ALLOWED_ATTACHMENT_TYPES[contentType];
    if (!allowedExts) {
      return { ok: false, error: 'Attachments must be PDF, PNG or JPG images.' };
    }
    const ext = attachmentExtension(filename);
    if (!allowedExts.includes(ext)) {
      return { ok: false, error: `File extension does not match ${contentType}.` };
    }
    const decoded = decodeBase64Size(item?.contentBase64);
    if (!decoded.ok) return { ok: false, error: decoded.error };
    if (decoded.size <= 0) return { ok: false, error: 'Attachment is empty.' };
    if (decoded.size > MAX_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: `Each attachment must be ${Math.round(MAX_ATTACHMENT_BYTES / 1024)} KB or smaller.`,
      };
    }
    cleaned.push({
      filename,
      contentType,
      size: decoded.size,
      contentBase64: decoded.cleanBase64,
    });
  }
  return { ok: true, attachments: cleaned };
}

/**
 * Validate subject/body/attachments for preview, test send and queueing.
 * Emojis are rejected everywhere (subjects, body, attachment names).
 */
function validateCampaignInput({ subject, body, attachments } = {}) {
  const cleanSubject = String(subject ?? '').trim();
  const cleanBody = String(body ?? '').replace(/\r\n/g, '\n').trim();

  if (cleanSubject.length < MIN_SUBJECT) {
    return { ok: false, error: `Subject must be at least ${MIN_SUBJECT} characters.` };
  }
  if (cleanSubject.length > MAX_SUBJECT) {
    return { ok: false, error: `Subject must be ${MAX_SUBJECT} characters or fewer.` };
  }
  if (/[\r\n]/.test(cleanSubject)) {
    return { ok: false, error: 'Subject must be a single line.' };
  }
  if (containsEmoji(cleanSubject)) {
    return { ok: false, error: 'Emojis are not allowed in campaign emails.' };
  }
  if (cleanBody.length < MIN_BODY) {
    return { ok: false, error: `Message must be at least ${MIN_BODY} characters.` };
  }
  if (cleanBody.length > MAX_BODY) {
    return { ok: false, error: `Message must be ${MAX_BODY} characters or fewer.` };
  }
  if (containsEmoji(cleanBody)) {
    return { ok: false, error: 'Emojis are not allowed in campaign emails.' };
  }

  const attachmentCheck = validateAttachments(attachments);
  if (!attachmentCheck.ok) return attachmentCheck;

  return {
    ok: true,
    value: {
      subject: cleanSubject,
      body: cleanBody,
      attachments: attachmentCheck.attachments,
    },
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function bodyToHtml(text) {
  const paragraphs = String(text || '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (!paragraphs.length) return '';
  return paragraphs
    .map(
      (block) =>
        `<p style="margin:0 0 14px;color:#374151;font-size:15px;line-height:1.65;">${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');
}

function renderCampaignHtml({ body, recipient, unsubscribeUrl }) {
  const personalised = replaceTokens(body, recipient);
  const safeUnsubscribe = escapeHtml(unsubscribeUrl || `${SITE_URL}/`);
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>eHub Market</title></head>
<body style="margin:0;padding:0;background-color:#F4F5F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F4F5F7;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#001450;border-radius:14px 14px 0 0;">
        <tr><td style="padding:20px 28px;">
          <span style="color:#FFFFFF;font-size:19px;font-weight:800;">eHub <span style="color:#FFF100;">Market</span></span>
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border-radius:0 0 14px 14px;">
        <tr><td style="padding:28px 28px 18px;">
          ${bodyToHtml(personalised)}
        </td></tr>
        <tr><td style="padding:16px 28px;border-top:1px solid #EEF0F3;">
          <p style="font-size:11.5px;color:#6B7280;margin:0 0 6px;line-height:1.5;">eHub Market &middot; ehubmarket.me</p>
          <p style="font-size:11px;color:#9CA3AF;margin:0;line-height:1.5;">You are receiving this because you have an eHub Market account. <a href="${safeUnsubscribe}" style="color:#003BFF;text-decoration:underline;">Unsubscribe from these emails</a>.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function renderCampaignText({ body, recipient, unsubscribeUrl }) {
  const personalised = replaceTokens(body, recipient);
  return `${personalised}\n\n--\neHub Market - ehubmarket.me\nUnsubscribe from these emails: ${unsubscribeUrl || SITE_URL}`;
}

function parsePositiveInt(value, fallback, { min = 1, max = 100000 } = {}) {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** Next UTC midnight in ms (Resend daily quota resets per UTC day). */
function nextUtcMidnightMs(nowMs = Date.now()) {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

function utcDayKey(nowMs = Date.now()) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * How many recipients the queue may send in this tick without exceeding the
 * Resend per-second rate or the daily quota.
 */
function computeSendBatch({ pendingCount, dailyRemaining, ratePerSecond }) {
  const pending = Math.max(0, Math.floor(Number(pendingCount) || 0));
  const remaining = Math.max(0, Math.floor(Number(dailyRemaining) || 0));
  const rate = Math.max(1, Math.floor(Number(ratePerSecond) || 2));
  const count = Math.min(pending, remaining, rate);
  return {
    count,
    dailyExhausted: remaining <= 0 && pending > 0,
    demand: Math.min(pending, rate),
  };
}

function resolveUnsubscribeSecret() {
  return (
    process.env.EMAIL_UNSUBSCRIBE_SECRET ||
    process.env.JWT_SECRET ||
    process.env.RESEND_API_KEY ||
    'ehub-market-unsubscribe'
  );
}

function signUnsubscribeToken(uid, secret = resolveUnsubscribeSecret()) {
  return crypto.createHmac('sha256', String(secret)).update(String(uid || '')).digest('hex').slice(0, 32);
}

function verifyUnsubscribeToken(uid, token, secret = resolveUnsubscribeSecret()) {
  if (!uid || !token) return false;
  const expected = signUnsubscribeToken(uid, secret);
  const given = String(token);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

module.exports = {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  ALLOWED_ATTACHMENT_TYPES,
  AUDIENCES,
  SITE_URL,
  TOKEN_NAMES,
  containsEmoji,
  normalizeAudience,
  matchesAudience,
  isOptedOut,
  replaceTokens,
  validateAttachments,
  validateCampaignInput,
  renderCampaignHtml,
  renderCampaignText,
  parsePositiveInt,
  nextUtcMidnightMs,
  utcDayKey,
  computeSendBatch,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
};
