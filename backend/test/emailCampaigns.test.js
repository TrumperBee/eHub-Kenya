// Run with: npm test (from the backend directory).
// Pure tests for bulk email campaign validation, rendering, queue maths and
// unsubscribe token signing: no Firebase or network dependency.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  ALLOWED_ATTACHMENT_TYPES,
  AUDIENCES,
  SITE_URL,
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
} = require('../src/services/emailCampaignHelpers');

const EMOJI = String.fromCodePoint(0x1f600);
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');

test('campaign validation enforces subject/body limits and rejects emojis', () => {
  const ok = validateCampaignInput({
    subject: '  Friday Drop is live  ',
    body: 'Fresh accounts are live on eHub Market this Friday.',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.subject, 'Friday Drop is live');
  assert.equal(ok.value.attachments.length, 0);

  assert.equal(validateCampaignInput({ subject: 'ab', body: 'Long enough body here' }).ok, false);
  assert.equal(validateCampaignInput({ subject: 'x'.repeat(151), body: 'Long enough body here' }).ok, false);
  assert.equal(validateCampaignInput({ subject: 'Line\nbreak', body: 'Long enough body here' }).ok, false);
  assert.equal(validateCampaignInput({ subject: 'Hello there', body: 'short' }).ok, false);
  assert.equal(
    validateCampaignInput({ subject: 'Hello there', body: 'x'.repeat(8001) }).ok,
    false
  );
  assert.equal(
    validateCampaignInput({ subject: `Hello ${EMOJI}`, body: 'Long enough body here' }).ok,
    false
  );
  assert.equal(
    validateCampaignInput({ subject: 'Hello there', body: `Long enough ${EMOJI} body` }).ok,
    false
  );
  const emojiSubject = validateCampaignInput({
    subject: `Hi ${EMOJI}`,
    body: 'Long enough body here',
  });
  assert.equal(emojiSubject.ok, false);
  assert.match(emojiSubject.error, /Emoji/i);
  assert.equal(containsEmoji('plain text'), false);
  assert.equal(containsEmoji(EMOJI), true);
});

test('attachment validation enforces type, extension, base64 and size limits', () => {
  assert.ok(MAX_ATTACHMENTS >= 1);
  assert.ok(MAX_ATTACHMENT_BYTES <= 1024 * 1024);
  assert.deepEqual(Object.keys(ALLOWED_ATTACHMENT_TYPES).sort(), [
    'application/pdf',
    'image/jpeg',
    'image/png',
  ]);

  const pdf = {
    filename: 'friday-drop.pdf',
    contentType: 'application/pdf',
    contentBase64: b64('%PDF-1.4 sample'),
  };
  const accepted = validateAttachments([pdf]);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.attachments.length, 1);
  assert.equal(accepted.attachments[0].size, Buffer.byteLength('%PDF-1.4 sample'));

  const reject = (attachment, pattern) => {
    const result = validateAttachments([attachment]);
    assert.equal(result.ok, false);
    assert.match(result.error, pattern);
  };
  reject({ ...pdf, contentType: 'application/zip' }, /PDF, PNG or JPG/);
  reject({ ...pdf, filename: 'friday.zip' }, /extension/i);
  reject({ ...pdf, filename: 'friday.png', contentType: 'application/pdf' }, /extension/i);
  reject({ ...pdf, filename: '../secret.pdf' }, /paths/i);
  reject({ ...pdf, filename: `.hidden.pdf` }, /paths/i);
  reject({ ...pdf, filename: `drop${EMOJI}.pdf` }, /Emoji/i);
  reject({ ...pdf, contentBase64: 'not-base64!!' }, /base64/i);
  reject({ ...pdf, contentBase64: 'A' }, /base64/i);
  reject({ ...pdf, contentBase64: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1).toString('base64') }, /KB or smaller/);

  const tooMany = validateAttachments(
    Array.from({ length: MAX_ATTACHMENTS + 1 }, () => pdf)
  );
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.error, /at most/i);
  assert.equal(validateAttachments(undefined).ok, true);
  assert.equal(validateAttachments('not-a-list').ok, false);
});

test('token replacement personalises known tokens and leaves unknown ones visible', () => {
  const data = { name: 'Jane Wanjiku', email: 'jane@example.com', username: 'janew' };
  assert.equal(
    replaceTokens('Hi {{name}} ({{firstName}}) - {{username}} <{{email}}>', data),
    'Hi Jane Wanjiku (Jane) - janew <jane@example.com>'
  );
  assert.equal(replaceTokens('Visit {{siteUrl}}', data), `Visit ${SITE_URL}`);
  assert.equal(replaceTokens('Hi {{name}}, {{unknown}}', data), 'Hi Jane Wanjiku, {{unknown}}');
  assert.equal(replaceTokens('Hi {{name}}', {}), 'Hi there');
});

test('rendered campaign HTML escapes content, injects personalisation and unsubscribe link', () => {
  const unsubscribeUrl = 'https://api.example.test/api/email/unsubscribe?uid=u1&token=abc';
  const html = renderCampaignHtml({
    body: 'Hi {{name}},\n\n<b>bold</b> offer at {{siteUrl}}',
    recipient: { name: 'Jane <Wanjiku>', email: 'jane@example.com', username: 'janew' },
    unsubscribeUrl,
  });
  assert.match(html, /Hi Jane &lt;Wanjiku&gt;/);
  assert.match(html, /&lt;b&gt;bold&lt;\/b&gt;/);
  assert.match(html, /https:\/\/www\.ehubmarket\.me/);
  assert.ok(html.includes('https://api.example.test/api/email/unsubscribe?uid=u1&amp;token=abc'));
  assert.match(html, /Unsubscribe from these emails/);
  assert.doesNotMatch(html, /\{\{name\}\}/);

  const text = renderCampaignText({
    body: 'Hi {{firstName}}',
    recipient: { name: 'Jane Wanjiku' },
    unsubscribeUrl,
  });
  assert.match(text, /^Hi Jane/);
  assert.ok(text.includes(unsubscribeUrl));
});

test('audiences and opt-out flags decide who receives a campaign', () => {
  assert.deepEqual(
    AUDIENCES.map((entry) => entry.id),
    ['all', 'buyers', 'sellers', 'seller_applicants']
  );
  assert.equal(normalizeAudience('SELLERS'), 'sellers');
  assert.equal(normalizeAudience('everyone'), 'all');

  const buyer = { role: 'buyer', sellerApproved: false };
  const seller = { role: 'seller', sellerApproved: true };
  const applicant = { role: 'buyer', sellerStatus: 'pending' };
  assert.equal(matchesAudience(buyer, 'all'), true);
  assert.equal(matchesAudience(buyer, 'buyers'), true);
  assert.equal(matchesAudience(seller, 'buyers'), false);
  assert.equal(matchesAudience(seller, 'sellers'), true);
  assert.equal(matchesAudience(buyer, 'sellers'), false);
  assert.equal(matchesAudience(applicant, 'seller_applicants'), true);
  assert.equal(matchesAudience(buyer, 'seller_applicants'), false);

  assert.equal(isOptedOut({}, {}), false);
  assert.equal(isOptedOut({ emailOptOut: true }, {}), true);
  assert.equal(isOptedOut({}, { marketingOptOut: true }), true);
  assert.equal(isOptedOut({ emailUnsubscribed: true }, {}), true);
  assert.equal(isOptedOut({}, { unsubscribed: true }), true);
});

test('Resend queue maths respects rate, daily quota and UTC-day reset', () => {
  assert.equal(parsePositiveInt('5', 2), 5);
  assert.equal(parsePositiveInt('abc', 2), 2);
  assert.equal(parsePositiveInt(0, 2, { min: 1 }), 1);
  assert.equal(parsePositiveInt(999, 2, { max: 10 }), 10);

  assert.deepEqual(
    computeSendBatch({ pendingCount: 100, dailyRemaining: 50, ratePerSecond: 2 }),
    { count: 2, dailyExhausted: false, demand: 2 }
  );
  assert.deepEqual(
    computeSendBatch({ pendingCount: 1, dailyRemaining: 50, ratePerSecond: 2 }),
    { count: 1, dailyExhausted: false, demand: 1 }
  );
  assert.deepEqual(
    computeSendBatch({ pendingCount: 10, dailyRemaining: 3, ratePerSecond: 5 }),
    { count: 3, dailyExhausted: false, demand: 5 }
  );
  assert.deepEqual(
    computeSendBatch({ pendingCount: 10, dailyRemaining: 0, ratePerSecond: 5 }),
    { count: 0, dailyExhausted: true, demand: 5 }
  );

  const midDay = Date.UTC(2026, 11, 23, 15, 30, 0);
  assert.equal(utcDayKey(midDay), '2026-12-23');
  assert.equal(nextUtcMidnightMs(midDay), Date.UTC(2026, 11, 24, 0, 0, 0));
  assert.ok(nextUtcMidnightMs(midDay) > midDay);
});

test('unsubscribe tokens are deterministic, uid-bound and timing-safe', () => {
  const token = signUnsubscribeToken('user123', 'secret-a');
  assert.equal(token, signUnsubscribeToken('user123', 'secret-a'));
  assert.equal(token.length, 32);
  assert.notEqual(token, signUnsubscribeToken('user456', 'secret-a'));
  assert.notEqual(token, signUnsubscribeToken('user123', 'secret-b'));
  assert.equal(verifyUnsubscribeToken('user123', token, 'secret-a'), true);
  assert.equal(verifyUnsubscribeToken('user456', token, 'secret-a'), false);
  assert.equal(verifyUnsubscribeToken('user123', 'wrong', 'secret-a'), false);
  assert.equal(verifyUnsubscribeToken('user123', '', 'secret-a'), false);
  assert.equal(verifyUnsubscribeToken('', token, 'secret-a'), false);
});
