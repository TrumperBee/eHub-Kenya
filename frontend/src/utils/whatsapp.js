// WhatsApp deep links used by the marketplace.
//
// wa.me takes the international number WITHOUT a leading "+" and the message
// body percent-encoded. encodeURIComponent leaves apostrophes alone, so we
// escape them explicitly to keep the generated link identical to the documented
// template (e.g. "I%27m").
export const ADMIN_WHATSAPP_NUMBER = '254713079528';
export const ADMIN_WHATSAPP_URL = `https://wa.me/${ADMIN_WHATSAPP_NUMBER}`;

export const encodeWhatsAppText = (text) =>
  encodeURIComponent(String(text || '')).replace(/'/g, '%27');

/**
 * Seller -> admin nudge after the seller has shared the login details and is
 * waiting for the buyer to finish checking the account. Includes the seller's
 * display name and the order id so the admin can act without asking which
 * order it is.
 */
export const buildSellerPayoutAlertUrl = ({ sellerName, orderId } = {}) => {
  const name = String(sellerName || '').trim() || 'a seller';
  const order = String(orderId || '').trim() || 'my order';
  const text =
    `Hello I'm ${name} I have shared the login details ` +
    `for order ${order} waiting for buyer confirmation and payment release`;
  return `${ADMIN_WHATSAPP_URL}?text=${encodeWhatsAppText(text)}`;
};

// Direct buyer <-> seller contact is only allowed once payment is confirmed.
// Never on unpaid/closed orders, and never on listings or public APIs.
export const DIRECT_CONTACT_STATUSES = [
  'payment_confirmed',
  'awaiting_seller_delivery',
  'in_transfer',
  'credentials_submitted',
  'disputed',
  'completed',
  'refunded',
];

export const canShowDirectContact = (status) =>
  DIRECT_CONTACT_STATUSES.includes(String(status || ''));

/**
 * wa.me needs a full international number: digits only, no "+", no spaces,
 * no leading zero. Users store Kenyan numbers as 0712..., 712... or
 * +254712..., so the local forms are rewritten to 254712...
 * Returns '' when the value cannot be a usable phone number.
 */
export const normalizeWhatsAppNumber = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';

  const digits = raw.replace(/\D/g, '');
  let number = digits;

  // 0712 345 678 (10 digits) or 712 345 678 (9 digits) -> 254712345678
  if (number.length === 10 && number.startsWith('0')) number = `254${number.slice(1)}`;
  else if (number.length === 9 && /^[17]/.test(number)) number = `254${number}`;

  // Anything shorter than a local number is not a real WhatsApp target.
  if (number.length < 9) return '';
  return number;
};

// Pre-filled openers with the order ID and the listing title.
const contactText = ({ role, orderId, listingTitle }) => {
  const order = String(orderId || '').trim() || 'my order';
  const title = String(listingTitle || '').trim();
  const titlePart = title ? ` (${title})` : '';
  return role === 'seller'
    ? `Hi, I'm the seller for your eHub Market order ${order}${titlePart}. Here are the login details for the handover.`
    : `Hi, I'm contacting you about my eHub Market order ${order}${titlePart}. Let's start the handover.`;
};

/**
 * Buyer -> seller. Returns null (render nothing) when the seller has not
 * published a usable WhatsApp number, per the "no broken button" rule.
 */
export const buildBuyerContactUrl = ({ sellerWhatsapp, orderId, listingTitle } = {}) => {
  const number = normalizeWhatsAppNumber(sellerWhatsapp);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeWhatsAppText(
    contactText({ role: 'buyer', orderId, listingTitle })
  )}`;
};

/** Seller -> buyer. Returns null when the buyer has no usable phone number. */
export const buildSellerContactUrl = ({ buyerPhone, orderId, listingTitle } = {}) => {
  const number = normalizeWhatsAppNumber(buyerPhone);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeWhatsAppText(
    contactText({ role: 'seller', orderId, listingTitle })
  )}`;
};
