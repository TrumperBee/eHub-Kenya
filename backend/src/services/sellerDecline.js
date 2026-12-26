// Seller decline sequence shared by the super admin console route and the
// Marketplace Admin Control Centre route. Dependencies are injected so the
// ordering (both Firestore writes before the email) can be unit-tested without
// Firebase, Resend or a clock.

const VALID_SELLER_UID = /^[A-Za-z0-9]{1,128}$/;

async function declineSellerApplication({
  uid,
  reason = '',
  adminUid = '',
  userRef,
  applicationRef,
  hasApplication = true,
  sendDeclined,
  serverTimestamp,
} = {}) {
  if (!VALID_SELLER_UID.test(uid || '')) {
    const err = new Error('Invalid seller id');
    err.code = 'INVALID_SELLER_ID';
    throw err;
  }
  if (!userRef || typeof serverTimestamp !== 'function') {
    throw new Error('declineSellerApplication: missing dependencies');
  }

  const cleanReason = String(reason || '').trim();

  // 1. Persist the decline on the user profile and, when an application
  //    document exists, on sellerApplications/{uid} so both admin dashboards
  //    and the applicant's own status page agree.
  await userRef.update({
    sellerStatus: 'declined',
    sellerApproved: false,
    declineReason: cleanReason,
    declinedAt: serverTimestamp(),
    declinedBy: adminUid,
    updatedAt: serverTimestamp(),
  });

  if (hasApplication && applicationRef) {
    await applicationRef.update({
      status: 'rejected',
      rejectionReason: cleanReason,
      reviewedAt: serverTimestamp(),
      reviewedBy: adminUid,
    });
  }

  // 2. Notify only after the documents are saved. A delivery problem must not
  //    undo a saved decline, so failures are logged and swallowed.
  if (typeof sendDeclined === 'function') {
    try {
      await sendDeclined({ uid, reason: cleanReason });
    } catch (err) {
      console.error('Decline email failed:', err.message);
    }
  }

  return { uid };
}

module.exports = { declineSellerApplication, VALID_SELLER_UID };
