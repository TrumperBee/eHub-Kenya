// Copy for the seller-approval welcome email, kept free of Firebase/Resend
// imports so it can be verified in tests without booting any infrastructure.

const WELCOME_SUBJECT = "You're approved as an eHub Market Seller!";

const CONGRATULATIONS =
  'Your seller account has been approved. You can now list eFootball accounts on eHub Market.';

const HOW_IT_WORKS_STEPS = [
  { title: 'Post listing', body: 'Add an eFootball account you actually own to your Transfer Room. Declare how the account is linked (Konami ID only, Google Play, Apple, Facebook or Other) and unlink it from Google Play, Apple or Facebook before handover if it is linked elsewhere.' },
  { title: 'Buyer pays', body: 'Payment is held securely in escrow while you prepare the account.' },
  { title: 'You receive order', body: 'Open the order from your Transfer Room and check the buyer’s notes. Chat with the buyer on WhatsApp from the order page.' },
  {
    title: 'Share the login within 5 hours',
    body: 'Share the account login with the buyer on WhatsApp (or use "Share the login here instead of WhatsApp" on the order page) within 5 hours of payment confirmation. If Konami emails a verification code to you, send it to the buyer when they ask.',
  },
  {
    title: 'Tap "Handover done"',
    body: 'Once the buyer has changed the email and password, tap "Handover done". The buyer then has 30 minutes to confirm the account is all good or report a problem.',
  },
];

const SELLER_RULES = [
  'Share the login details within 5 hours of payment confirmation or your account will be warned',
  'Accounts with 3 warnings will be permanently suspended',
  'Only list accounts you actually own and can deliver',
  'Unlink accounts linked to Google Play, Apple, Facebook or other services before handover',
  'No fake listings — this results in immediate ban',
];

const FIRST_PAYOUT_COPY =
  'After the buyer confirms the handover (or the 30-minute check window ends without a problem), the order completes and the admin will send your payout to the M-Pesa number registered on your account within 24 hours.';

const WHATSAPP_URL = 'https://wa.me/254713079528';

// Public fee copy follows the live settings/platformFee.feePercent value so it
// can never claim a fee the marketplace is not currently charging (or go stale
// when the super admin changes the rate).
const feeRule = (feePercent = 0) => {
  const percent = Number(feePercent);
  return Number.isFinite(percent) && percent > 0
    ? `Platform fee is ${percent}% deducted from your payout.`
    : 'There is no platform fee right now — you receive the full sale amount.';
};

module.exports = {
  WELCOME_SUBJECT,
  CONGRATULATIONS,
  HOW_IT_WORKS_STEPS,
  SELLER_RULES,
  FIRST_PAYOUT_COPY,
  WHATSAPP_URL,
  feeRule,
};
