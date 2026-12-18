const multer = require('multer');
const cloudflareService = require('../services/cloudflareService');

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_EVIDENCE_FILES = 3;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      return cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
    }
    cb(null, true);
  },
});

// Dispute evidence: image types only, 5MB each, up to 3 screenshots.
const uploadEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_EVIDENCE_FILES },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      return cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
    }
    cb(null, true);
  },
});

function evidenceErrorMessage(err) {
  if (!err) return null;
  if (err.code === 'LIMIT_FILE_SIZE') return 'Each screenshot must be 5MB or smaller.';
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return `You can upload up to ${MAX_EVIDENCE_FILES} screenshots.`;
  }
  return err.message || 'Screenshot upload failed.';
}

/** Wrap multer so limit/type errors return a clean 400 JSON response. */
function uploadEvidenceMiddleware(req, res, next) {
  uploadEvidence.array('files', MAX_EVIDENCE_FILES)(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, error: evidenceErrorMessage(err) });
    }
    next();
  });
}

async function uploadImages(req, res, next) {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }

    if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) {
      return res.status(500).json({ error: 'Image upload is not configured. Set Cloudflare R2 credentials in the backend environment variables.' });
    }

    const results = await cloudflareService.uploadImages(req.files);
    const urls = results.map(r => r.url);

    res.json({ success: true, urls });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: err.message || 'Image upload failed. Check Cloudflare R2 configuration.' });
  }
}

/** Authenticated dispute-evidence upload handler (R2). Returns public URLs. */
async function uploadEvidenceImages(req, res) {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, error: 'Choose at least one screenshot to upload.' });
  }
  if (req.files.length > MAX_EVIDENCE_FILES) {
    return res.status(400).json({ success: false, error: `You can upload up to ${MAX_EVIDENCE_FILES} screenshots.` });
  }
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) {
    return res.status(500).json({
      success: false,
      error: 'Screenshot upload is not configured yet. Contact admin on WhatsApp instead.',
    });
  }
  try {
    const results = await cloudflareService.uploadImages(req.files);
    return res.json({ success: true, urls: results.map((r) => r.url) });
  } catch (err) {
    console.error('Evidence upload error:', err);
    return res.status(500).json({ success: false, error: 'Screenshot upload failed. Try again or contact admin on WhatsApp.' });
  }
}

async function deleteImage(req, res, next) {
  try {
    const { fileName } = req.body;
    if (!fileName) {
      return res.status(400).json({ error: 'fileName is required' });
    }
    await cloudflareService.deleteImage(fileName);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  upload,
  uploadImages,
  uploadEvidence,
  uploadEvidenceMiddleware,
  uploadEvidenceImages,
  deleteImage,
  ALLOWED_TYPES,
  MAX_FILE_SIZE,
  MAX_EVIDENCE_FILES,
};
