#!/usr/bin/env node
/**
 * Backfill listing snapshots onto existing orders.
 *
 * New orders snapshot the listing title, full description, squad photo URLs,
 * price and listing stats (tier, platform, optional division/level, gold coins,
 * GP, featured players) when they are created. Sold Accounts cards read that
 * snapshot first so they keep working if the listing is edited or removed.
 *
 * This script fills only the fields an order is missing, from its listing
 * document, and never overwrites an existing snapshot field.
 *
 * SAFE BY DEFAULT - prints what it would do and writes nothing.
 *
 * Usage:
 *   node scripts/backfillOrderListingSnapshots.js            # dry run
 *   node scripts/backfillOrderListingSnapshots.js --apply    # perform writes
 *
 * Requires the same FIREBASE_* environment variables as the server.
 */

require('dotenv').config();

const { admin, adminDb } = require('../src/services/firebaseAdmin');
const {
  missingListingSnapshotFields,
} = require('../src/services/listingSnapshot');

const APPLY = process.argv.includes('--apply');
const BATCH_SIZE = 400;
const MAX_LOGGED_EXAMPLES = 15;

function log(action, detail) {
  console.log(`[${APPLY ? 'apply' : 'dry-run'}] ${action}: ${detail}`);
}

async function commitInBatches(operations) {
  for (let i = 0; i < operations.length; i += BATCH_SIZE) {
    const batch = adminDb.batch();
    operations.slice(i, i + BATCH_SIZE).forEach((op) => op(batch));
    if (APPLY) await batch.commit();
  }
}

async function main() {
  console.log('Order listing snapshot backfill');
  console.log(APPLY ? 'Mode: APPLY (writes will happen)' : 'Mode: DRY RUN (no writes)');

  const [ordersSnap, listingsSnap] = await Promise.all([
    adminDb.collection('orders').get(),
    adminDb.collection('listings').get(),
  ]);

  const listingsById = new Map();
  listingsSnap.docs.forEach((doc) => listingsById.set(doc.id, doc.data() || {}));

  const operations = [];
  let withListing = 0;
  let listingMissing = 0;
  let alreadyComplete = 0;
  let updated = 0;

  ordersSnap.docs.forEach((doc) => {
    const order = doc.data() || {};
    if (!order.listingId) return;
    const listing = listingsById.get(order.listingId);
    if (!listing) {
      listingMissing += 1;
      return;
    }
    withListing += 1;

    const patch = missingListingSnapshotFields(order, listing);
    const fields = Object.keys(patch);
    if (fields.length === 0) {
      alreadyComplete += 1;
      return;
    }

    updated += 1;
    if (updated <= MAX_LOGGED_EXAMPLES) {
      log('order backfill', `${doc.id} (listing ${order.listingId}) <- ${fields.join(', ')}`);
    }
    operations.push((batch) =>
      batch.update(adminDb.doc(`orders/${doc.id}`), {
        ...patch,
        listingSnapshotBackfilledAt: admin.firestore.FieldValue.serverTimestamp(),
      })
    );
  });

  if (updated > MAX_LOGGED_EXAMPLES) {
    console.log(`... and ${updated - MAX_LOGGED_EXAMPLES} more orders`);
  }

  await commitInBatches(operations);

  console.log(
    `[orders] ${ordersSnap.size} scanned, ${withListing} with listing, ` +
      `${updated} ${APPLY ? 'updated' : 'to update'}, ${alreadyComplete} already complete, ` +
      `${listingMissing} with missing listing`
  );

  if (!APPLY) {
    console.log('\nRe-run with --apply to perform these writes.');
  }
  console.log('Done.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  });
