const express = require('express');
const { adminDb } = require('../services/firebaseAdmin');
const { buildSitemapXml } = require('../utils/sitemap');

const router = express.Router();

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
let cache = { xml: '', expiresAt: 0 };

function sendXml(res, xml) {
  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  return res.status(200).send(xml);
}

async function loadActiveListings() {
  // Only the status filter is applied server-side (equality-only query, so no
  // composite index is needed); flagged documents are filtered in memory.
  const snapshot = await adminDb
    .collection('listings')
    .where('status', '==', 'active')
    .get();
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

/**
 * GET /sitemap.xml
 * Public XML sitemap: static pages plus one URL per active, non-flagged
 * listing. Cached for one hour in memory and at the edge.
 */
router.get('/sitemap.xml', async (req, res, next) => {
  const now = Date.now();
  if (cache.xml && now < cache.expiresAt) {
    return sendXml(res, cache.xml);
  }

  try {
    const listings = await loadActiveListings();
    const xml = buildSitemapXml(listings);
    cache = { xml, expiresAt: Date.now() + CACHE_TTL_MS };
    return sendXml(res, xml);
  } catch (err) {
    // Prefer a slightly stale sitemap over a 500 for crawlers.
    if (cache.xml) return sendXml(res, cache.xml);
    return next(err);
  }
});

/** Test helper: clear the in-memory sitemap cache. */
router.clearSitemapCache = () => {
  cache = { xml: '', expiresAt: 0 };
};

module.exports = router;
