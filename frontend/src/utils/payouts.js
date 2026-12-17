// Platform payout maths (frontend side).
//
// The fee percentage is NOT hardcoded here: callers pass the live value read
// from settings/platformFee.feePercent (admin endpoints return it, and the
// public /api/settings/platform-fee endpoint exposes it to seller pages).

const toAmount = (amount) => {
  const n = Number(amount);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const normalizeFeePercent = (feePercent) => {
  const n = Number(feePercent);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const platformFee = (amount, feePercent = 0) =>
  Math.round(toAmount(amount) * (normalizeFeePercent(feePercent) / 100));

export const sellerPayout = (amount, feePercent = 0) => {
  const n = toAmount(amount);
  return n - platformFee(n, feePercent);
};

/** The moment an order became "completed", with sensible legacy fallbacks. */
export const completedAtMs = (order) => {
  const value =
    order?.completedAt || order?.resolvedAt || order?.updatedAt || order?.createdAt;
  if (!value) return 0;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (typeof value.toMillis === 'function') return value.toMillis();
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};
