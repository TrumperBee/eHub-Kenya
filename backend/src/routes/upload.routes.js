// Authenticated uploads backed by Cloudflare R2.
//
// Listings/avatars are uploaded from the frontend to Firebase Storage, but
// dispute evidence screenshots are uploaded here: images only (JPEG/PNG/WebP),
// 5MB each, up to 3 per request. Returns public R2 URLs that the caller then
// submits with the dispute or dispute reply.
const express = require('express');
const router = express.Router();
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const {
  uploadEvidenceMiddleware,
  uploadEvidenceImages,
} = require('../controllers/uploadController');

router.post(
  '/dispute-evidence',
  verifyFirebaseToken,
  uploadEvidenceMiddleware,
  uploadEvidenceImages
);

module.exports = router;
