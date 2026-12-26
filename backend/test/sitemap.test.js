// Run with: npm test (from the backend directory).
// Pure tests: no Firebase or network dependency.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  SITE_URL,
  STATIC_PATHS,
  escapeXml,
  isIndexableListing,
  toLastmod,
  listingLastmod,
  listingUrl,
  buildSitemapXml,
} = require('../src/utils/sitemap');

test('static paths cover the public trust and browse pages', () => {
  assert.equal(SITE_URL, 'https://www.ehubmarket.me');
  assert.deepEqual(STATIC_PATHS, ['/', '/browse', '/about', '/faq', '/how-it-works', '/friday-drops']);
});

test('escapeXml escapes XML special characters', () => {
  assert.equal(escapeXml(`A & B <c> "d" 'e'`), 'A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos;');
});

test('isIndexableListing only accepts active, non-flagged listings', () => {
  assert.equal(isIndexableListing({ id: '1', status: 'active' }), true);
  assert.equal(isIndexableListing({ id: '2', status: 'sold' }), false);
  assert.equal(isIndexableListing({ id: '3', status: 'reserved' }), false);
  assert.equal(isIndexableListing({ id: '4', status: 'removed' }), false);
  assert.equal(isIndexableListing({ id: '5', status: 'paused' }), false);
  assert.equal(isIndexableListing({ id: '6', status: 'active', flagged: true }), false);
  assert.equal(isIndexableListing(null), false);
});

test('toLastmod handles Firestore timestamps, Dates, numbers and ISO strings', () => {
  const date = new Date('2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod(date), '2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod(date.getTime()), '2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod('2026-12-01T10:20:30.000Z'), '2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod({ toDate: () => date }), '2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod({ _seconds: Math.floor(date.getTime() / 1000) }), '2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod({ seconds: Math.floor(date.getTime() / 1000) }), '2026-12-01T10:20:30.000Z');
  assert.equal(toLastmod(null), null);
  assert.equal(toLastmod('not-a-date'), null);
});

test('listingLastmod prefers updatedAt and falls back to createdAt', () => {
  const updated = new Date('2026-12-10T00:00:00.000Z');
  const created = new Date('2026-12-01T00:00:00.000Z');
  assert.equal(listingLastmod({ updatedAt: updated, createdAt: created }), updated.toISOString());
  assert.equal(listingLastmod({ createdAt: created }), created.toISOString());
  assert.equal(listingLastmod({}), null);
});

test('listingUrl uses the real listing route and encodes the id', () => {
  assert.equal(listingUrl('abc123'), 'https://www.ehubmarket.me/listing/abc123');
  assert.equal(listingUrl('a/b c'), 'https://www.ehubmarket.me/listing/a%2Fb%20c');
});

test('buildSitemapXml includes static pages and only active, non-flagged listings', () => {
  const updated = new Date('2026-12-15T12:00:00.000Z');
  const created = new Date('2026-12-01T12:00:00.000Z');
  const xml = buildSitemapXml([
    { id: 'active-1', status: 'active', updatedAt: updated, createdAt: created, title: 'Squad' },
    { id: 'active-2', status: 'active', createdAt: created },
    { id: 'sold-1', status: 'sold', updatedAt: updated },
    { id: 'reserved-1', status: 'reserved', updatedAt: updated },
    { id: 'removed-1', status: 'removed', updatedAt: updated },
    { id: 'paused-1', status: 'paused', updatedAt: updated },
    { id: 'flagged-1', status: 'active', flagged: true, updatedAt: updated },
    { status: 'active' },
  ]);

  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/browse<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/about<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/faq<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/how-it-works<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/friday-drops<\/loc>/);

  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/listing\/active-1<\/loc>\s*<lastmod>2026-12-15T12:00:00\.000Z<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/listing\/active-2<\/loc>\s*<lastmod>2026-12-01T12:00:00\.000Z<\/lastmod>/);

  for (const excluded of ['sold-1', 'reserved-1', 'removed-1', 'paused-1', 'flagged-1']) {
    assert.doesNotMatch(xml, new RegExp(excluded));
  }

  // No query-string, search, order or private routes in the sitemap.
  assert.doesNotMatch(xml, /[?&](q|tier|sort|minPrice|maxPrice)=/);
  assert.doesNotMatch(xml, /\/orders|\/transfer-room|\/account|\/dashboard|\/hub-command|\/marketplace-admin|\/search/);
});

test('buildSitemapXml omits lastmod when no valid timestamp exists and tolerates bad input', () => {
  const xml = buildSitemapXml([{ id: 'no-date', status: 'active' }]);
  assert.match(xml, /<loc>https:\/\/www\.ehubmarket\.me\/listing\/no-date<\/loc>\s*<\/url>/);
  assert.doesNotMatch(xml, /<lastmod>/);
  assert.doesNotThrow(() => buildSitemapXml(null));
  assert.doesNotThrow(() => buildSitemapXml('nope'));
});

test('buildSitemapXml deduplicates listing ids', () => {
  const xml = buildSitemapXml([
    { id: 'dup', status: 'active' },
    { id: 'dup', status: 'active' },
  ]);
  const matches = xml.match(/\/listing\/dup</g) || [];
  assert.equal(matches.length, 1);
});
