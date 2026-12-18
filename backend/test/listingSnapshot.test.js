// Run with: npm test (from the backend directory).
// Pure tests: no Firebase or network dependency.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  snapshotFromListing,
  missingListingSnapshotFields,
  MAX_SNAPSHOT_PHOTOS,
} = require('../src/services/listingSnapshot');

const FULL_LISTING = {
  title: '  Legendary Squad  ',
  description: 'Full team with 12 epic players.',
  photos: ['https://img/1.jpg', ' ', 'https://img/2.jpg'],
  price: 4500,
  tier: 'legendary',
  platform: 'android',
  division: 'Division 1',
  overallRating: '3420',
  goldCoins: 1200,
  gp: 850,
  featuredPlayers: ['Messi', '', 'Mbappe', 'Messi', 42],
  accountLinkType: 'Google Play',
};

test('snapshotFromListing captures the full listing detail set', () => {
  const snapshot = snapshotFromListing(FULL_LISTING);
  assert.deepEqual(snapshot, {
    listingTitle: 'Legendary Squad',
    listingDescription: 'Full team with 12 epic players.',
    listingPhotos: ['https://img/1.jpg', 'https://img/2.jpg'],
    listingPrice: 4500,
    listingTier: 'legendary',
    listingPlatform: 'android',
    listingDivision: 'Division 1',
    listingLevel: '3420',
    listingGoldCoins: 1200,
    listingGp: 850,
    listingFeaturedPlayers: ['Messi', 'Mbappe', 'Messi'],
    listingAccountLinkType: 'google_play',
  });
});

test('snapshotFromListing tolerates missing/legacy fields', () => {
  const snapshot = snapshotFromListing({
    title: 'Starter',
    photos: 'not-an-array',
    price: 'abc',
    level: 'Gold 2',
    overallRating: '3400',
  });
  assert.equal(snapshot.listingTitle, 'Starter');
  assert.deepEqual(snapshot.listingPhotos, []);
  assert.equal(snapshot.listingPrice, 0);
  assert.equal(snapshot.listingLevel, 'Gold 2');
  assert.deepEqual(snapshot.listingFeaturedPlayers, []);
  // Legacy listings without an account link type normalise to an empty string.
  assert.equal(snapshot.listingAccountLinkType, '');
});

test('snapshotFromListing caps photos', () => {
  const photos = Array.from({ length: 8 }, (_, index) => `https://img/${index}.jpg`);
  const snapshot = snapshotFromListing({ photos });
  assert.equal(snapshot.listingPhotos.length, MAX_SNAPSHOT_PHOTOS);
});

test('missingListingSnapshotFields fills only missing values and never overwrites', () => {
  const patch = missingListingSnapshotFields(
    {
      listingTitle: 'Edited by admin',
      listingDescription: '',
      listingPhotos: ['https://already/1.jpg'],
      listingGoldCoins: 0,
    },
    FULL_LISTING
  );

  assert.equal('listingTitle' in patch, false);
  assert.equal(patch.listingDescription, 'Full team with 12 epic players.');
  assert.equal('listingPhotos' in patch, false);
  assert.equal(patch.listingGoldCoins, 1200);
  assert.equal(patch.listingPrice, 4500);
  assert.equal(patch.listingTier, 'legendary');
  assert.equal(patch.listingDivision, 'Division 1');
});

test('missingListingSnapshotFields skips listing values that are empty', () => {
  const patch = missingListingSnapshotFields(
    { listingTitle: '' },
    { title: '', description: '', photos: [], price: 0, goldCoins: 0, gp: 0 }
  );
  assert.deepEqual(patch, {});
});
