import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AUDIENCE_OPTIONS,
  MAX_ATTACHMENT_BYTES,
  MAX_CAMPAIGN_ATTACHMENTS,
  TOKEN_OPTIONS,
  audienceLabel,
  buildCampaignPreview,
  containsEmoji,
  firstNameOf,
  formatBytes,
  recipientName,
  replaceTokens,
  sampleRecipient,
  validateAttachmentMeta,
  validateCampaignInput,
} from './emailCampaignPreview.js';

const EMOJI = String.fromCodePoint(0x1f680);

test('audiences and token options cover the composer controls', () => {
  assert.deepEqual(
    AUDIENCE_OPTIONS.map((entry) => entry.id),
    ['all', 'buyers', 'sellers', 'seller_applicants']
  );
  assert.ok(TOKEN_OPTIONS.some((entry) => entry.token === '{{firstName}}'));
  assert.ok(TOKEN_OPTIONS.some((entry) => entry.token === '{{siteUrl}}'));
  assert.equal(audienceLabel('sellers'), 'Sellers');
  assert.equal(audienceLabel('custom'), 'Custom selection');
});

test('token replacement personalises previews and keeps unknown tokens visible', () => {
  const recipient = {
    name: 'Jane Wanjiku',
    firstName: 'Jane',
    email: 'jane@example.com',
    username: 'janew',
  };
  assert.equal(
    replaceTokens('Hi {{name}} ({{firstName}}) {{username}} {{email}} {{siteUrl}} {{missing}}', recipient),
    'Hi Jane Wanjiku (Jane) janew jane@example.com https://www.ehubmarket.me {{missing}}'
  );
  assert.equal(replaceTokens('Hi {{ firstName }}', { name: 'Mary Ann' }), 'Hi Mary');
  assert.equal(recipientName({}), 'there');
  assert.equal(recipientName({ username: 'kim' }), 'kim');
  assert.equal(firstNameOf(''), 'there');

  const preview = buildCampaignPreview({
    subject: 'Hi {{firstName}}',
    body: 'Hello {{name}},\nWelcome to {{siteUrl}}',
    recipient,
  });
  assert.equal(preview.subject, 'Hi Jane');
  assert.match(preview.body, /Hello Jane Wanjiku/);
  assert.match(preview.body, /https:\/\/www\.ehubmarket\.me/);
  assert.match(preview.footer, /ehubmarket\.me/);
});

test('sampleRecipient prefers the first eligible selected person then the first eligible person', () => {
  const recipients = [
    { uid: 'opted', name: 'Opted Out', email: 'o@example.com', optedOut: true },
    { uid: 'b', name: 'Bob Buyer', email: 'b@example.com', optedOut: false },
    { uid: 'c', name: 'Cate Seller', username: 'cate', email: 'c@example.com', optedOut: false },
  ];
  assert.equal(sampleRecipient(recipients, ['opted', 'c']).firstName, 'Cate');
  assert.equal(sampleRecipient(recipients, []).name, 'Bob Buyer');
  assert.equal(sampleRecipient([], []).name, 'Jane Wanjiku');
});

test('campaign validation enforces limits and rejects emojis', () => {
  const valid = { subject: 'Friday Drop is live', body: 'Fresh accounts are live on eHub Market.' };
  assert.equal(validateCampaignInput(valid).ok, true);
  assert.equal(validateCampaignInput({ ...valid, subject: 'ab' }).ok, false);
  assert.equal(validateCampaignInput({ ...valid, subject: 'x'.repeat(151) }).ok, false);
  assert.equal(validateCampaignInput({ ...valid, subject: 'Two\nlines' }).ok, false);
  assert.equal(validateCampaignInput({ ...valid, body: 'short' }).ok, false);
  assert.equal(validateCampaignInput({ ...valid, body: 'x'.repeat(8001) }).ok, false);
  assert.match(validateCampaignInput({ ...valid, subject: `Hi ${EMOJI}` }).error, /Emojis/);
  assert.match(validateCampaignInput({ ...valid, body: `Hello there ${EMOJI}` }).error, /Emojis/);
  assert.equal(containsEmoji('plain'), false);
  assert.equal(containsEmoji(EMOJI), true);
  assert.equal(
    validateCampaignInput({ ...valid, attachments: new Array(MAX_CAMPAIGN_ATTACHMENTS + 1).fill({}) }).ok,
    false
  );
});

test('attachment metadata validation mirrors the backend type and size limits', () => {
  assert.equal(MAX_ATTACHMENT_BYTES, 700 * 1024);
  assert.equal(validateAttachmentMeta({ filename: 'drop.pdf', contentType: 'application/pdf', size: 1024 }).ok, true);
  assert.equal(validateAttachmentMeta({ filename: 'photo.JPG', contentType: 'image/jpeg', size: 2048 }).ok, true);
  assert.equal(validateAttachmentMeta({ filename: 'drop.zip', contentType: 'application/zip', size: 10 }).ok, false);
  assert.equal(validateAttachmentMeta({ filename: 'drop.png', contentType: 'application/pdf', size: 10 }).ok, false);
  assert.equal(validateAttachmentMeta({ filename: '../drop.pdf', contentType: 'application/pdf', size: 10 }).ok, false);
  assert.equal(validateAttachmentMeta({ filename: `.hidden.pdf`, contentType: 'application/pdf', size: 10 }).ok, false);
  assert.equal(validateAttachmentMeta({ filename: `drop${EMOJI}.pdf`, contentType: 'application/pdf', size: 10 }).ok, false);
  assert.equal(validateAttachmentMeta({ filename: 'empty.pdf', contentType: 'application/pdf', size: 0 }).ok, false);
  assert.equal(
    validateAttachmentMeta({ filename: 'big.pdf', contentType: 'application/pdf', size: MAX_ATTACHMENT_BYTES + 1 }).ok,
    false
  );
  assert.equal(validateAttachmentMeta({ filename: 'x'.repeat(121) + '.pdf', contentType: 'application/pdf', size: 10 }).ok, false);
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.0 MB');
});
