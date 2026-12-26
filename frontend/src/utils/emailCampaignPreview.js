// Pure helpers for the admin bulk email composer (preview, validation and
// attachment checks). Mirrors backend/src/services/emailCampaignHelpers.js so
// the composer can show instant feedback while the backend stays authoritative.

export const MAX_CAMPAIGN_ATTACHMENTS = 2;
export const MAX_ATTACHMENT_BYTES = 700 * 1024;
export const SITE_URL = 'https://www.ehubmarket.me';

export const AUDIENCE_OPTIONS = [
  { id: 'all', label: 'All users', hint: 'Everyone with an email address' },
  { id: 'buyers', label: 'Buyers', hint: 'Accounts that are not approved sellers' },
  { id: 'sellers', label: 'Sellers', hint: 'Approved sellers only' },
  { id: 'seller_applicants', label: 'Seller applicants', hint: 'Applicants awaiting review' },
];

export const TOKEN_OPTIONS = [
  { token: '{{name}}', label: 'Full name' },
  { token: '{{firstName}}', label: 'First name' },
  { token: '{{email}}', label: 'Email' },
  { token: '{{username}}', label: 'Username' },
  { token: '{{siteUrl}}', label: 'Site URL' },
];

export const ATTACHMENT_TYPES = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
};

// Built from code points so the source stays emoji-free.
const EMOJI_RE = new RegExp(
  '[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{1F000}-\\u{1F2FF}\\u{FE0F}]',
  'u'
);

export function containsEmoji(value) {
  return EMOJI_RE.test(String(value ?? ''));
}

export function audienceLabel(id) {
  return AUDIENCE_OPTIONS.find((entry) => entry.id === id)?.label || 'Custom selection';
}

export function recipientName(person = {}) {
  const name = String(
    person.name || person.displayName || person.desiredSellerName || person.username || ''
  ).trim();
  return name || 'there';
}

export function firstNameOf(name) {
  const clean = String(name || '').trim();
  if (!clean || clean.toLowerCase() === 'there') return 'there';
  return clean.split(/\s+/)[0];
}

export function replaceTokens(template, data = {}) {
  const name = recipientName(data);
  const map = {
    name,
    firstname: firstNameOf(name),
    email: String(data.email || '').trim(),
    username: String(data.username || '').trim(),
    siteurl: SITE_URL,
  };
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, rawKey) => {
    const key = String(rawKey).toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : match;
  });
}

export function sampleRecipient(recipients = [], selectedUids = []) {
  const eligible = (recipients || []).filter((person) => !person.optedOut);
  const chosen = (selectedUids || [])
    .map((uid) => eligible.find((person) => person.uid === uid))
    .find(Boolean);
  const person = chosen || eligible[0];
  if (!person) {
    return { name: 'Jane Wanjiku', firstName: 'Jane', email: 'jane@example.com', username: 'janew' };
  }
  const name = recipientName(person);
  return {
    name,
    firstName: firstNameOf(name),
    email: person.email || 'jane@example.com',
    username: person.username || 'janew',
  };
}

export function buildCampaignPreview({ subject, body, recipient }) {
  return {
    subject: replaceTokens(subject, recipient),
    body: replaceTokens(body, recipient),
    footer: `eHub Market · ehubmarket.me`,
  };
}

export function validateCampaignInput({ subject, body, attachments = [] } = {}) {
  const cleanSubject = String(subject ?? '').trim();
  const cleanBody = String(body ?? '').replace(/\r\n/g, '\n').trim();

  if (cleanSubject.length < 3) return { ok: false, error: 'Subject must be at least 3 characters.' };
  if (cleanSubject.length > 150) return { ok: false, error: 'Subject must be 150 characters or fewer.' };
  if (/[\r\n]/.test(cleanSubject)) return { ok: false, error: 'Subject must be a single line.' };
  if (containsEmoji(cleanSubject)) return { ok: false, error: 'Emojis are not allowed in campaign emails.' };
  if (cleanBody.length < 10) return { ok: false, error: 'Message must be at least 10 characters.' };
  if (cleanBody.length > 8000) return { ok: false, error: 'Message must be 8000 characters or fewer.' };
  if (containsEmoji(cleanBody)) return { ok: false, error: 'Emojis are not allowed in campaign emails.' };
  if (attachments.length > MAX_CAMPAIGN_ATTACHMENTS) {
    return { ok: false, error: `You can attach at most ${MAX_CAMPAIGN_ATTACHMENTS} files.` };
  }
  for (const file of attachments) {
    const check = validateAttachmentMeta(file);
    if (!check.ok) return check;
  }
  return { ok: true };
}

export function validateAttachmentMeta({ filename, contentType, size } = {}) {
  const name = String(filename || '').trim();
  if (!name || name.length > 120) {
    return { ok: false, error: 'Attachment needs a file name (max 120 characters).' };
  }
  if (/[\\/]/.test(name) || name.startsWith('.')) {
    return { ok: false, error: 'Attachment file names cannot contain paths.' };
  }
  if (containsEmoji(name)) return { ok: false, error: 'Emojis are not allowed in attachment names.' };
  const allowed = ATTACHMENT_TYPES[contentType];
  if (!allowed) return { ok: false, error: 'Attachments must be PDF, PNG or JPG images.' };
  const ext = (/\.[a-z0-9]+$/i.exec(name)?.[0] || '').toLowerCase();
  if (!allowed.includes(ext)) {
    return { ok: false, error: `File extension does not match ${contentType}.` };
  }
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) return { ok: false, error: 'Attachment is empty.' };
  if (bytes > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: `Each attachment must be ${Math.round(MAX_ATTACHMENT_BYTES / 1024)} KB or smaller.` };
  }
  return { ok: true };
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
