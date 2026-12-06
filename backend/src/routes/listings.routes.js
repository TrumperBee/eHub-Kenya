const express = require('express');
const router = express.Router();
const { admin, adminDb } = require('../services/firebaseAdmin');
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');

const listingRef = (id) => adminDb.collection('listings').doc(id);

/**
 * POST /api/listings/:id/view
 * Increments the view count for a listing. Public endpoint (no auth required).
 * Uses Admin SDK to bypass Firestore client rules.
 */
router.post('/:id/view', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, error: 'Listing ID required' });
    }

    const ref = listingRef(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ success: false, error: 'Listing not found' });
    }

    await ref.update({
      viewCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;