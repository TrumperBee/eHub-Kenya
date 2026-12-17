// Platform payout maths (backend side).
//
// The fee percentage is NOT hardcoded here: every caller reads the live value
// from settings/platformFee.feePercent (via services/adminData.getPlatformFeePercent)
// and passes it in. That keeps payouts, emails and dashboard figures in sync
// whenever the super admin changes the setting.

const toAmount = (amount) => {
  const n = Number(amount);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const normalizeFeePercent = (feePercent) => {
  const n = Number(feePercent);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const platformFee = (amount, feePercent = 0) =>
  Math.round(toAmount(amount) * (normalizeFeePercent(feePercent) / 100));

const sellerPayout = (amount, feePercent = 0) =>
  toAmount(amount) - platformFee(amount, feePercent);

module.exports = { normalizeFeePercent, platformFee, sellerPayout };
