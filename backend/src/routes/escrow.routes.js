const express = require('express');
const router = express.Router();
const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
const escrowController = require('../controllers/escrowController');

router.post('/release', verifyFirebaseToken, escrowController.release);
router.post('/dispute', verifyFirebaseToken, escrowController.dispute);
router.post('/dispute/reply', verifyFirebaseToken, escrowController.replyToDispute);
router.post('/delivery', verifyFirebaseToken, escrowController.submitDelivery);
router.post('/credentials/reveal', verifyFirebaseToken, escrowController.revealCredentials);
router.post('/handover/share-login', verifyFirebaseToken, escrowController.shareLogin);
router.post('/handover/buyer-logged-in', verifyFirebaseToken, escrowController.markBuyerLoggedIn);
router.post('/handover/buyer-changed-credentials', verifyFirebaseToken, escrowController.markBuyerChangedCredentials);
router.post('/handover/done', verifyFirebaseToken, escrowController.handoverDone);
router.post('/handover/confirm', verifyFirebaseToken, escrowController.confirmHandover);
router.post('/resolve', verifyFirebaseToken, escrowController.resolve);
router.post('/release-matured', verifyFirebaseToken, escrowController.releaseMatured);

module.exports = router;
