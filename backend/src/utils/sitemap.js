// Pure helpers that build the public XML sitemap. Kept free of Firebase
// imports so the sitemap can be verified in tests without booting any
// infrastructure.

const SITE_URL = 'https://www.ehubmarket.me';

// Public, indexable pages. Query-string variants (search, filters) and
// private/account routes are deliberately never listed here.
const STATIC_PATHS = ['/', '/browse', '/about', '/faq', '/how-it-works', '/friday-drops'];

/** Escape text for XML element content (also safe inside attributes). */
function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Only active, non-flagged listings are public. Sold, reserved, removed,
 * paused and flagged documents must never appear in the sitemap.
 */
function isIndexableListing(listing) {
  if (!listing || typeof listing !== 'object') return false;
  return listing.status === 'active' && listing.flagged !== true;
}

/**
 * Convert a Firestore Timestamp, Date, epoch number or ISO string to an
 * ISO-8601 string suitable for <lastmod>, or null when unavailable/invalid.
 */
function toLastmod(value) {
  if (!value) return null;

  let date = null;
  if (typeof value.toDate === 'function') {
    date = value.toDate();
  } else if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'number' || typeof value === 'string') {
    date = new Date(value);
  } else if (typeof value._seconds === 'number') {
    date = new Date(value._seconds * 1000);
  } else if (typeof value.seconds === 'number') {
    date = new Date(value.seconds * 1000);
  }

  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function listingLastmod(listing) {
  return toLastmod(listing.updatedAt) || toLastmod(listing.createdAt);
}

function listingUrl(id) {
  return `${SITE_URL}/listing/${encodeURIComponent(id)}`;
}

/**
 * Build the sitemap XML for static public pages plus one URL per active,
 * non-flagged listing using the real listing route and its update time.
 */
function buildSitemapXml(listings = []) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  for (const path of STATIC_PATHS) {
    const loc = path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`;
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(loc)}</loc>`);
    lines.push('  </url>');
  }

  const seen = new Set();
  for (const listing of Array.isArray(listings) ? listings : []) {
    if (!isIndexableListing(listing)) continue;
    const id = listing.id;
    if (typeof id !== 'string' || !id.trim() || seen.has(id)) continue;
    seen.add(id);

    const loc = listingUrl(id);
    const lastmod = listingLastmod(listing);
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(loc)}</loc>`);
    if (lastmod) lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
    lines.push('  </url>');
  }

  lines.push('</urlset>');
  return lines.join('\n');
}

module.exports = {
  SITE_URL,
  STATIC_PATHS,
  escapeXml,
  isIndexableListing,
  toLastmod,
  listingLastmod,
  listingUrl,
  buildSitemapXml,
};
