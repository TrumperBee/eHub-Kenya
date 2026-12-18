// Listing details snapshotted onto an order at purchase time.
//
// Listings can be edited, sold, re-listed or removed after a sale. The order
// keeps its own copy of what the buyer actually paid for (title, description,
// squad photos, price and the listing stats) so admin Sold Accounts cards stay
// intact even if the listing document later changes or disappears.

const { normalizeAccountLinkType } = require('./handoverStages');

const MAX_SNAPSHOT_PHOTOS = 5;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function photoList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((photo) => typeof photo === 'string' && photo.trim())
    .map((photo) => photo.trim())
    .slice(0, MAX_SNAPSHOT_PHOTOS);
}

function playerList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((player) => typeof player === 'string' && player.trim())
    .map((player) => player.trim())
    .slice(0, 30);
}

function amount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Builds the listing snapshot fields written onto an order.
 * Optional division/level fields are stored when a listing carries them.
 */
function snapshotFromListing(listing = {}) {
  const data = listing || {};
  return {
    listingTitle: text(data.title),
    listingDescription: text(data.description),
    listingPhotos: photoList(data.photos),
    listingPrice: amount(data.price),
    listingTier: text(data.tier),
    listingPlatform: text(data.platform),
    listingDivision: text(data.division),
    listingLevel: text(data.level) || text(data.overallRating),
    listingGoldCoins: amount(data.goldCoins),
    listingGp: amount(data.gp),
    listingFeaturedPlayers: playerList(data.featuredPlayers),
    listingAccountLinkType: normalizeAccountLinkType(data.accountLinkType),
  };
}

function isEmptyValue(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'number') return !Number.isFinite(value) || value === 0;
  return false;
}

/**
 * Returns only the snapshot fields that the order is missing (or has empty)
 * and the listing can actually supply. Used by the backfill script so an
 * existing order snapshots are never overwritten.
 */
function missingListingSnapshotFields(order = {}, listing = {}) {
  const existing = order || {};
  const snapshot = snapshotFromListing(listing);
  const patch = {};
  Object.entries(snapshot).forEach(([field, value]) => {
    if (isEmptyValue(value)) return;
    if (!isEmptyValue(existing[field])) return;
    patch[field] = value;
  });
  return patch;
}

module.exports = {
  snapshotFromListing,
  missingListingSnapshotFields,
  MAX_SNAPSHOT_PHOTOS,
};
