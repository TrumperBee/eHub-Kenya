// eHub Kenya transactional email service (Resend).
//
// Rules enforced here:
//   - Emails are only triggered from backend events AFTER the order/drop state
//     change has been persisted (controllers call these; failures never bubble).
//   - Idempotent: each event carries a stable key (e.g. seller-payment-confirmed-<orderId>)
//     recorded in Firestore `emailEvents`. A claimed/sent event is never resent.
//   - Sensitive data (login passwords, API keys, eHub credentials) is NEVER emailed.
//   - Only safe metadata is logged (type, orderId, recipient, status).
//   - Without RESEND_API_KEY configured, senders skip silently so development
//     and order flows stay unbroken.

const { Resend } = require('resend');
const { admin, adminDb } = require('./firebaseAdmin');
const logger = require('../utils/logger');
const { platformFee, sellerPayout } = require('../utils/payouts');
const { getPlatformFeePercent } = require('./adminData');
const {
  WELCOME_SUBJECT,
  CONGRATULATIONS,
  HOW_IT_WORKS_STEPS,
  SELLER_RULES,
  FIRST_PAYOUT_COPY,
  WHATSAPP_URL,
  feeRule,
} = require('../utils/sellerApprovalCopy');
const { PAYOUT_SENT_SUBJECT, buildPayoutSentMessage } = require('../utils/payoutSentCopy');

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
const FROM_NAME = process.env.RESEND_FROM_NAME || 'eHub Kenya';
const { FRONTEND_URL } = require('../config');

const FROM = `${FROM_NAME} <${FROM_EMAIL}>`;
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;

// Payout alerts go to the marketplace operator (manual M-Pesa payouts).
const ADMIN_PAYOUT_EMAIL = 'ochiengv250@gmail.com';
const SUPPORT_EMAIL = 'support@ehubmarket.me';
const MARKET_FOOTER = `eHub Market &middot; ${SUPPORT_EMAIL} &middot; This is an automated message`;

if (!RESEND_API_KEY) {
  logger.warn('RESEND_API_KEY is not set — transactional emails are disabled (order flows keep working).');
} else if (!process.env.RESEND_FROM_EMAIL) {
  logger.warn('RESEND_FROM_EMAIL is not set — sending from onboarding@resend.dev (Resend sandbox). Configure a verified domain so recipients beyond the account owner receive mail.');
}

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const formatKES = (amount) => `KES ${Number(amount || 0).toLocaleString('en-KE')}`;

function orderUrl(order) {
  const id = (order && order.id) || '';
  return `${FRONTEND_URL}/orders/${id}`;
}

async function getUserEmail(uid) {
  if (!uid) return null;
  try {
    // SECURITY: email lives in the private contact document now. Fall back to
    // the legacy public field only for users the migration has not touched.
    const [privateSnap, publicSnap] = await Promise.all([
      adminDb.doc(`users/${uid}/private/contact`).get(),
      adminDb.doc(`users/${uid}`).get(),
    ]);
    const privateData = privateSnap.exists ? privateSnap.data() : {};
    const publicData = publicSnap.exists ? publicSnap.data() : {};
    return privateData.email || publicData.email || null;
  } catch (err) {
    logger.warn(`getUserEmail lookup failed for ${uid}: ${err.message}`);
    return null;
  }
}

// Safe seller profile used for the admin payout alert (name + payout phone).
// SECURITY: merges the owner-only contact document so payouts keep working
// without keeping phone/email on the publicly readable user document.
async function getUserProfile(uid) {
  if (!uid) return null;
  try {
    const [publicSnap, privateSnap] = await Promise.all([
      adminDb.doc(`users/${uid}`).get(),
      adminDb.doc(`users/${uid}/private/contact`).get(),
    ]);
    if (!publicSnap.exists) return null;
    const profile = publicSnap.data();
    const contact = privateSnap.exists ? privateSnap.data() : {};
    return {
      ...profile,
      email: contact.email || profile.email || null,
      phoneNumber: contact.phoneNumber || profile.phoneNumber || null,
      sellerWhatsapp:
        contact.whatsappNumber || contact.sellerWhatsapp || profile.sellerWhatsapp || null,
    };
  } catch (err) {
    logger.warn(`getUserProfile lookup failed for ${uid}: ${err.message}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

async function claimEvent(eventKey) {
  const ref = adminDb.doc(`emailEvents/${eventKey}`);
  try {
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) throw new Error('EVENT_ALREADY_NOTIFIED');
      tx.set(ref, { eventKey, status: 'sending', claimedAt: new Date().toISOString() });
    });
    return true;
  } catch (err) {
    if (err.code === 'already-exists' || err.message === 'EVENT_ALREADY_NOTIFIED') return false;
    return false;
  }
}

async function runWithIdempotency(eventKey, sendFn) {
  if (!resend) {
    logger.warn(`email skipped (RESEND_API_KEY not set): ${eventKey}`);
    return { status: 'not_configured' };
  }
  if (!(await claimEvent(eventKey))) {
    logger.info(`email skipped (already handled): ${eventKey}`);
    return { status: 'skipped' };
  }
  try {
    const result = await sendFn();
    if (result && result.error) {
      throw new Error(result.error.message || 'Resend error');
    }
    await adminDb.doc(`emailEvents/${eventKey}`).update({
      status: 'sent',
      sentAt: new Date().toISOString(),
    });
    logger.info(`email sent: ${eventKey}`);
    return { status: 'sent' };
  } catch (err) {
    await adminDb.doc(`emailEvents/${eventKey}`).delete().catch(() => {});
    logger.error(`email failed: ${eventKey} — ${err.message}`);
    return { status: 'failed' };
  }
}

/**
 * Reusable Resend sender. Resolves with the provider response on success and
 * throws on failure so callers (and the idempotency wrapper) can retry later.
 * With no RESEND_API_KEY the message is skipped instead of throwing.
 */
async function sendEmail(to, subject, htmlBody, options = {}) {
  if (!to) throw new Error('sendEmail: recipient is required');
  if (!subject) throw new Error('sendEmail: subject is required');
  if (!htmlBody) throw new Error('sendEmail: html body is required');

  if (!resend) {
    logger.warn(`sendEmail skipped (RESEND_API_KEY not set): ${subject}`);
    return { status: 'not_configured' };
  }

  const payload = { from: FROM, to, subject, html: htmlBody };
  if (options.text) payload.text = options.text;
  if (options.attachments) payload.attachments = options.attachments;
  if (options.headers) payload.headers = options.headers;

  const result = await resend.emails.send(payload);
  if (result && result.error) {
    throw new Error(result.error.message || 'Resend error');
  }
  return { status: 'sent', id: (result && result.data && result.data.id) || null };
}

function sendRaw({ to, subject, html, text, attachments }) {
  return sendEmail(to, subject, html, { text, attachments });
}

// ---------------------------------------------------------------------------
// HTML template
// ---------------------------------------------------------------------------

function renderLayout({ eyebrow, title, bodyHtml, cta, footnote }) {
  const ctaHtml = cta
    ? `<div style="margin:26px 0 6px;text-align:center;">
         <a href="${cta.url}" style="background-color:#003BFF;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:14px 28px;border-radius:10px;display:inline-block;">${cta.label}</a>
       </div>
       <p style="font-size:11px;color:#9CA3AF;text-align:center;margin:8px 0 0;">${cta.hint || ''}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background-color:#F4F5F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F4F5F7;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#0E0E10;border-radius:14px 14px 0 0;">
        <tr>
          <td style="padding:22px 28px;">
            <span style="color:#FFFFFF;font-size:19px;font-weight:800;letter-spacing:0.5px;">eFootball <span style="color:#FFF100;">Hub</span></span>
            <span style="color:#9CA3AF;font-size:13px;font-weight:600;margin-left:8px;letter-spacing:2px;">KENYA</span>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border-radius:0 0 14px 14px;">
        <tr><td style="padding:28px 28px 20px;">
          ${eyebrow ? `<p style="font-size:11px;font-weight:700;letter-spacing:1.5px;color:#003BFF;text-transform:uppercase;margin:0 0 8px;">${esc(eyebrow)}</p>` : ''}
          <h1 style="font-size:21px;color:#171717;margin:0 0 14px;line-height:1.3;">${esc(title)}</h1>
          <div style="font-size:14.5px;color:#374151;line-height:1.65;">${bodyHtml}</div>
          ${ctaHtml}
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #EEF0F3;">
          <p style="font-size:11.5px;color:#9CA3AF;margin:0 0 6px;line-height:1.5;">${footnote || ""}</p>
          <p style="font-size:10.5px;color:#C4C9D0;margin:0;line-height:1.5;">You received this email because you are a member of eHub Kenya. Please do not reply to this automated email — reach out inside your order chat instead.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Shared content builders
// ---------------------------------------------------------------------------

const bodyP = (text) => `<p style="margin:0 0 12px;color:#374151;">${text}</p>`;
const bodyStrong = (text) => `<strong style="color:#171717;">${text}</strong>`;
const bodyList = (items) =>
  `<ul style="margin:0 0 14px;padding-left:20px;">
     ${items.map((i) => `<li style="margin-bottom:7px;">${i}</li>`).join('')}
   </ul>`;
const bodyBox = (text) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">
     <tr><td style="background:#F3F5FF;border-left:4px solid #003BFF;border-radius:8px;padding:12px 14px;font-size:13.5px;color:#222;">
       ${text}</td></tr>
   </table>`;

// Bold red notice used by the buyer handover/inspection emails.
const bodyWarning = (text) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">
     <tr><td style="background:#FEF2F2;border-left:4px solid #C8102E;border-radius:8px;padding:13px 14px;font-size:14px;font-weight:700;color:#B91C1C;line-height:1.5;">
       ${text}</td></tr>
   </table>`;

// ---------------------------------------------------------------------------
// Seller order guide — rendered inline in the email body
// ---------------------------------------------------------------------------
// This used to ship as a "eHub Seller Order Guide.pdf" attachment. Resend's
// Node SDK JSON-serialises attachment content, so a raw Buffer was not sent as
// a real PDF: recipients got an HTML-looking file with a .pdf name that only a
// browser could open. The guide is plain text, so it is rendered directly in
// the email body instead — sellers can read it without opening any attachment.

const SELLER_GUIDE_STEPS = [
  {
    title: 'Check the order',
    body: 'Open the order from your Seller Dashboard as soon as "Payment confirmed" appears. Every step below happens on the order page.',
  },
  {
    title: 'Read the buy notes',
    body: 'The buyer may include account requirements (e.g. must-have players, GP, coins). Deliver exactly what was promised. If your account is linked to Google Play, Apple, Facebook or another service, unlink it before handover.',
  },
  {
    title: 'Share the login details',
    body: 'Tap "Chat with Buyer on WhatsApp" on the order page and share the account login within 5 hours of payment confirmation. You can also use "Share the login here instead of WhatsApp" on the order page.',
  },
  {
    title: 'Send the code when the buyer asks',
    body: 'If Konami emails a verification code to your email, read it out to the buyer as soon as they ask for it. If the login does not work, check it yourself before sending it.',
  },
  {
    title: 'Tap "Handover done"',
    body: 'Once the buyer has changed the email and password, tap "Handover done" on the order page. The buyer then has 30 minutes to check the account, confirm everything is all good, or report a problem.',
  },
  {
    title: 'Get paid by admin',
    body: 'Once the buyer confirms — or the 30-minute check window ends with no problem — the order completes and your payout is queued. Payouts are processed manually to your registered payout phone. Keep your payout phone number up to date in your seller profile.',
  },
];

const SELLER_GUIDE_RULES = [
  'Use only the order page WhatsApp button or the private order page to share login details — never in public comments, reviews, or anywhere else.',
  'Never share your eHub password, M-Pesa details, or payout phone with anyone, including buyers and eHub staff.',
  'Keep your payout phone number current so admin can pay you without delays.',
];

function sellerOrderGuideHtml() {
  const stepRows = SELLER_GUIDE_STEPS.map((step, index) => `
    <tr>
      <td width="34" valign="top" style="padding:0 10px 14px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td width="24" height="24" align="center" valign="middle" style="background:#003BFF;border-radius:6px;color:#FFF100;font-size:12px;font-weight:700;">${index + 1}</td>
        </tr></table>
      </td>
      <td valign="top" style="padding:0 0 14px;">
        <p style="margin:0 0 3px;font-size:13.5px;font-weight:700;color:#111111;">${esc(step.title)}</p>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#4B5563;">${esc(step.body)}</p>
      </td>
    </tr>`).join('');

  const ruleItems = SELLER_GUIDE_RULES
    .map((rule) => `<li style="margin-bottom:5px;">${esc(rule)}</li>`)
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #EEF0F3;border-radius:10px;border-collapse:separate;overflow:hidden;margin:4px 0 16px;">
    <tr><td style="padding:16px 16px 2px;background:#FAFAFB;">
      <p style="margin:0 0 2px;font-size:15px;font-weight:700;color:#003BFF;">eHub Seller Order Guide</p>
      <p style="margin:0 0 14px;font-size:12.5px;color:#6B7280;">Complete every paid order quickly and safely to get paid.</p>
      <p style="margin:0 0 12px;font-size:13px;font-weight:700;color:#111111;">Your 6-step checklist after a buyer pays:</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${stepRows}</table>
    </td></tr>
    <tr><td style="padding:0 16px 16px;background:#FAFAFB;">
      <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#003BFF;">Security rules you must follow</p>
      <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.6;color:#4B5563;">${ruleItems}</ul>
      <p style="margin:12px 0 0;font-size:12.5px;line-height:1.6;color:#4B5563;"><strong style="color:#111111;">Need help?</strong> Open the order and ask in the private order chat. Admin is on the order and will help resolve any questions or disputes.</p>
    </td></tr>
  </table>`;
}

// ---------------------------------------------------------------------------
// eHub Market transactional layout (brand blue #003BFF / yellow #FFF100)
// ---------------------------------------------------------------------------

function renderMarketLayout({ title, bodyHtml, cta, footerHtml }) {
  const ctaHtml = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px auto 4px;">
         <tr><td style="border-radius:10px;background-color:${cta.background || '#FFF100'};">
           <a href="${esc(cta.url)}" style="display:inline-block;padding:14px 30px;font-size:15px;font-weight:700;text-decoration:none;color:${cta.color || '#111111'};">${esc(cta.label)}</a>
         </td></tr>
       </table>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background-color:#F4F5F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F4F5F7;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#003BFF;border-radius:14px 14px 0 0;">
        <tr>
          <td style="padding:22px 28px;">
            <span style="color:#FFFFFF;font-size:20px;font-weight:800;letter-spacing:0.4px;">eHub</span>
            <span style="color:#FFF100;font-size:20px;font-weight:800;letter-spacing:0.4px;margin-left:6px;">Market</span>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border-radius:0 0 14px 14px;">
        <tr><td style="padding:30px 28px 24px;">
          <h1 style="font-size:22px;color:#111111;margin:0 0 16px;line-height:1.3;">${esc(title)}</h1>
          <div style="font-size:14.5px;color:#374151;line-height:1.65;">${bodyHtml}</div>
          ${ctaHtml}
        </td></tr>
        <tr><td style="padding:16px 28px;border-top:1px solid #EEF0F3;background-color:#FAFAFB;">
          <p style="font-size:11.5px;color:#6B7280;margin:0;line-height:1.6;">${footerHtml || MARKET_FOOTER}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function payoutRow(label, value, { emphasis } = {}) {
  const style = emphasis
    ? 'padding:10px 14px;border-bottom:1px solid #EEF0F3;font-size:14px;font-weight:700;color:#111111;'
    : 'padding:10px 14px;border-bottom:1px solid #EEF0F3;font-size:14px;color:#374151;';
  return `<tr>
    <td style="${style}background:#FAFAFB;width:48%;">${esc(label)}</td>
    <td style="${style}">${value}</td>
  </tr>`;
}

function payoutTable(order, sellerPhone, feePercent = 0) {
  // The fee line follows settings/platformFee.feePercent (read fresh by each
  // caller) so the email always matches the live payout split.
  const feeRow =
    feePercent > 0
      ? payoutRow(
          `Platform Fee (${feePercent}%)`,
          `- ${formatKES(platformFee(order.amount, feePercent))}`
        )
      : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #EEF0F3;border-radius:10px;border-collapse:separate;overflow:hidden;margin:0 0 18px;">
    ${payoutRow('Listing', esc(order.listingTitle || 'Account listing'))}
    ${payoutRow('Sale Amount', formatKES(order.amount))}
    ${feeRow}
    ${payoutRow('Amount to Send Seller', formatKES(sellerPayout(order.amount, feePercent)), { emphasis: true })}
    ${payoutRow('Seller Display Name', esc(order.sellerDisplayName || 'Not provided'))}
    ${payoutRow('Seller Phone Number', esc(sellerPhone || 'Not provided'))}
  </table>`;
}

function orderCta(order, label, hint = '') {
  return { url: orderUrl(order), label, hint };
}

// ---------------------------------------------------------------------------
// Event senders (idempotent, non-throwing)
// ---------------------------------------------------------------------------

// Buyer: payment confirmed
async function sendBuyerPaymentConfirmedEmail(order) {
  if (!order || !order.buyerEmail) return;
  const key = `buyer-payment-confirmed-${order.id}`;
  await runWithIdempotency(key, async () => {
    const title = `Payment Confirmed — ${order.listingTitle || 'your purchase'}`;
    const bodyHtml =
      bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
      bodyP(`Your payment of ${bodyStrong(formatKES(order.amount))} for "${esc(order.listingTitle || 'your purchase')}" has been confirmed via ${esc(order.paymentChannel || 'M-Pesa')}.`) +
      bodyP(`The seller has been notified. Chat with the seller on WhatsApp from your order page to start the handover: the seller shares the login, you change the email and password, then the seller taps "Handover done".`) +
      bodyBox(
        bodyStrong(`NEXT STEP:`)+` Open your order to chat with the seller on WhatsApp and follow the handover stages. After the seller taps "Handover done", you have 30 minutes to check the account and confirm or report a problem.`
      ) +
      bodyP(`Your account login details are only shared privately between you and the seller on the order page — they are never sent by email. If anything looks wrong, report a problem from your order page and admin will review it.`);
    return sendRaw({
      to: order.buyerEmail,
      subject: `Payment Confirmed — eHub Kenya`,
      html: renderLayout({
        eyebrow: 'Payment Received',
        title,
        bodyHtml,
        cta: orderCta(order, 'VIEW ORDER'),
        footnote: `Order ${order.id} · ${formatKES(order.amount)} — account login details never appear in this email.`,
      }),
      text: `Payment confirmed for ${formatKES(order.amount)}. Track your order: ${orderUrl(order)}`,
    });
  });
}

// Email 1 — seller: buyer paid, share the login details now.
async function sendSellerPaymentReceivedEmail(order) {
  if (!order) return;
  const sellerEmail = await getUserEmail(order.sellerId);
  if (!sellerEmail) {
    logger.warn(`seller-payment email skipped (no email on user ${order.sellerId}): ${order.id}`);
    return;
  }
  const key = `seller-payment-confirmed-${order.id}`;
  await runWithIdempotency(key, async () => {
    const listingTitle = order.listingTitle || 'your listing';
    const amount = order.amount ?? order.paidAmount;

    const bodyHtml =
      bodyP(`Your listing ${bodyStrong(esc(listingTitle))} has been purchased for ${bodyStrong(formatKES(amount))}.`) +
      bodyP('Payment is held securely in escrow.') +
      bodyP('Open the order and tap "Chat with Buyer on WhatsApp" to share the login details within 5 hours. You can also use "Share the login here instead of WhatsApp" on the order page.') +
      bodyP('If Konami emails you a verification code, send it to the buyer when they ask. Once the buyer has changed the email and password, tap "Handover done". The buyer then has 30 minutes to check the account, confirm, or report a problem.') +
      sellerOrderGuideHtml();

    return sendEmail(
      sellerEmail,
      'New Sale on eHub Market — Share the Login Details',
      renderMarketLayout({
        title: 'You have a new sale!',
        bodyHtml,
        cta: { url: `${FRONTEND_URL}/transfer-room`, label: 'Go to Transfer Room' },
      }),
      {
        text:
          `You have a new sale! ${listingTitle} sold for ${formatKES(amount)}. ` +
          `Payment is held securely in escrow. Share the login details from your Transfer Room: ` +
          `${FRONTEND_URL}/transfer-room. ` +
          `The 6-step seller guide and security rules are included in this email.`,
      }
    );
  });
}

// Seller: login details shared (WhatsApp tap or optional on-site form).
async function sendSellerCredentialsSubmittedEmail(order) {
  if (!order) return;
  const sellerEmail = await getUserEmail(order.sellerId);
  if (!sellerEmail) return;
  const key = `seller-credentials-submitted-${order.id}`;
  await runWithIdempotency(key, async () => {
    const title = `Login Details Shared — "${esc(order.listingTitle || 'your listing')}"`;
    const bodyHtml =
      bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
      bodyP(`You shared the login details for "${esc(order.listingTitle || 'your listing')}".`) +
      bodyP(`The buyer can now log in, change the email and password, and check the account. If the buyer asks for a Konami verification code, send it to them as soon as it arrives in your email.`) +
      bodyP(`When the buyer confirms they have changed the email and password, tap "Handover done" on the order page. The buyer then has 30 minutes to check the account before the order completes and your payout is queued.`) +
      bodyBox(`Keep an eye on the order page. If the buyer reports a problem, reply there with any evidence — never outside the order page.`);
    return sendRaw({
      to: sellerEmail,
      subject: `Login Details Shared`,
      html: renderLayout({
        eyebrow: 'Order Update',
        title,
        bodyHtml,
        cta: orderCta(order, 'Track Your Order'),
        footnote: `Order ${order.id} · ${formatKES(order.amount)} · payout queued after the buyer confirms or the check window ends.`,
      }),
      text: `Login details shared for order ${order.id}. Tap Handover done once the buyer is finished. Track the order: ${orderUrl(order)}`,
    });
  });
}

// Email 2 — buyer: seller shared the login details. The 30-minute window
// starts later, only when the seller taps "Handover done".
async function sendBuyerCredentialsReadyEmail(order) {
  if (!order || !order.buyerEmail) return;
  const key = `buyer-credentials-ready-${order.id}`;
  await runWithIdempotency(key, async () => {
    const bodyHtml =
      bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
      bodyP(`The seller has shared the login details for "${esc(order.listingTitle || 'your order')}". Chat with the seller on WhatsApp from your order page or open the order to view the details if the seller shared them there.`) +
      bodyP('Sign in, change the email and password, and tell the seller when you are done. If Konami asks for a code, the seller receives it by email and sends it to you when you ask.') +
      bodyP('The 30-minute check window has NOT started yet. It starts only when the seller taps "Handover done".') +
      bodyWarning('Your 30-minute check window starts when the seller taps "Handover done" — not before');

    return sendEmail(
      order.buyerEmail,
      'Login Details Shared — Next Steps',
      renderMarketLayout({
        title: 'The seller has shared the login details',
        bodyHtml,
        cta: { url: orderUrl(order), label: 'View My Order' },
      }),
      {
        text:
          `The seller has shared the login details for "${order.listingTitle || 'your order'}". ` +
          `Log in, change the email and password, and tell the seller when you are done. ` +
          `The 30-minute check window starts only when the seller taps Handover done. ${orderUrl(order)}`,
      }
    );
  });
}

// Email 2b — buyer: seller tapped "Handover done"; the 30-minute inspection
// window is now running.
async function sendBuyerHandoverDoneEmail(order) {
  if (!order || !order.buyerEmail) return;
  const key = `buyer-handover-done-${order.id}`;
  await runWithIdempotency(key, async () => {
    const bodyHtml =
      bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
      bodyP(`The seller has marked the handover done for "${esc(order.listingTitle || 'your order')}".`) +
      bodyWarning('Check the account now. You have 30 minutes to confirm or report a problem.') +
      bodyP('If everything is all good, tap "Confirm, all good" on your order page. The order completes immediately and the payout is queued for the seller.') +
      bodyP('If something is wrong, tap "Report a problem" and choose a reason, add a note and up to 3 screenshots. The order is frozen while admin reviews it.') +
      bodyP('If you do nothing, the order completes automatically when the 30 minutes end.');

    return sendEmail(
      order.buyerEmail,
      'Handover Done — Check the Account Now',
      renderMarketLayout({
        title: 'Handover done — check the account now',
        bodyHtml,
        cta: { url: orderUrl(order), label: 'Check the Account Now' },
      }),
      {
        text:
          `The seller marked the handover done for "${order.listingTitle || 'your order'}". ` +
          `Check the account now. You have 30 minutes to confirm or report a problem. ${orderUrl(order)}`,
      }
    );
  });
}

// Email 3 — admin: order completed, manual payout required.
async function sendAdminPayoutRequiredEmail(order) {
  if (!order || !order.id) return;
  const key = `admin-payout-required-${order.id}`;
  await runWithIdempotency(key, async () => {
    const seller = await getUserProfile(order.sellerId);
    const sellerName =
      order.sellerDisplayName ||
      (seller && (seller.sellerDisplayName || seller.displayName || seller.username)) ||
      'Not provided';
    const sellerPhone =
      (seller && (seller.sellerWhatsapp || seller.phoneNumber)) || order.sellerPhone || '';
    const feePercent = await getPlatformFeePercent();
    const payout = sellerPayout(order.amount, feePercent);

    const bodyHtml =
      payoutTable({ ...order, sellerDisplayName: sellerName }, sellerPhone, feePercent) +
      bodyP('Log in to the admin panel to mark as paid after sending.');

    return sendEmail(
      ADMIN_PAYOUT_EMAIL,
      'PAYOUT REQUIRED — Sale Completed on eHub Market',
      renderMarketLayout({
        title: 'A sale has been completed. Manual payout required.',
        bodyHtml,
        cta: {
          url: `${FRONTEND_URL}/hub-command-af29x`,
          label: 'Open Admin Payouts',
          background: '#003BFF',
          color: '#FFFFFF',
        },
      }),
      {
        text:
          `Payout required for order ${order.id}: ${order.listingTitle || 'listing'} sold for ` +
          `${formatKES(order.amount)}. ` +
          (feePercent > 0 ? `Platform fee ${formatKES(platformFee(order.amount, feePercent))}. ` : '') +
          `Send ${formatKES(payout)} to ${sellerName} (${sellerPhone || 'phone not provided'}). ` +
          `Mark as paid: ${FRONTEND_URL}/hub-command-af29x`,
      }
    );
  });
}

// Buyer + seller: order completed (escrow released)
async function sendOrderCompletedEmail(order) {
  const sellerEmail = await getUserEmail(order.sellerId);
  const tasks = [];

  if (order.buyerEmail) {
    tasks.push(runWithIdempotency(`buyer-order-completed-${order.id}`, async () => {
      const title = `Order Completed — "${esc(order.listingTitle || 'your purchase')}"`;
      const bodyHtml =
        bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
        bodyP(`Your order is now ${bodyStrong('complete')}. Thank you for shopping with eHub Kenya.`) +
        bodyP(`If you run into any issue with the account later, use the order page to reach the seller or raise a dispute.`);
      return sendRaw({
        to: order.buyerEmail,
        subject: `Order Completed`,
        html: renderLayout({
          eyebrow: 'Order Complete',
          title,
          bodyHtml,
          cta: orderCta(order, 'View Your Order'),
          footnote: `Order ${order.id} · keep this order page accessible for future support.`,
        }),
        text: `Your order ${order.id} is complete. View it: ${orderUrl(order)}`,
      });
    }));
  }

  if (sellerEmail) {
    tasks.push(runWithIdempotency(`seller-order-completed-${order.id}`, async () => {
      const title = `Escrow Released — Payout Pending`;
      const bodyHtml =
        bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
        bodyP(`The handover for "${esc(order.listingTitle || 'your listing')}" is complete.`) +
        bodyP(`Your payment of ${bodyStrong(formatKES(order.amount))} has been ${bodyStrong('released from escrow')} and is now being processed by admin to your registered payout phone.`) +
        bodyBox(`Payout is processed manually to your payout phone. If your payout phone number changed, update it in your seller profile so admin can pay you without delay.`);
      return sendRaw({
        to: sellerEmail,
        subject: `Escrow Released — Payout Pending`,
        html: renderLayout({
          eyebrow: 'Funds Released',
          title,
          bodyHtml,
          cta: orderCta(order, 'View Your Order'),
          footnote: `Order ${order.id} · ${formatKES(order.amount)} released to seller.`,
        }),
        text: `Escrow released for order ${order.id}. Payout to your payout phone is pending admin processing. ${orderUrl(order)}`,
      });
    }));
  }

  await Promise.all(tasks);
}

// Seller: paid order still has no login details shared after 5 hours.
async function sendSellerOverdueReminderEmail(order) {
  if (!order || !order.id) return { status: 'skipped' };
  const sellerEmail = await getUserEmail(order.sellerId);
  if (!sellerEmail) return { status: 'no_recipient' };

  return runWithIdempotency(`seller-overdue-reminder-${order.id}`, async () => {
    const title = 'Action Required — Share the Login Details';
    const bodyHtml =
      bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
      bodyP(
        `Your order for "${esc(order.listingTitle || 'your listing')}" was paid ` +
        `${bodyStrong('over 5 hours ago')}, and the buyer is still waiting for the login details.`
      ) +
      bodyWarning(
        'You have a paid order waiting for the login details. Share them now to avoid account restrictions.'
      ) +
      bodyP(
        'Open the order and tap "Chat with Buyer on WhatsApp" to share the login, or use "Share the login here instead of WhatsApp" on the order page.'
      ) +
      bodyP(
        `If the login details are not shared within 24 hours of payment, a warning is added to your seller account. Three warnings suspend the account.`
      );

    return sendRaw({
      to: sellerEmail,
      subject: 'Action Required: Share the login details for your eHub Market order',
      html: renderMarketLayout({
        title,
        bodyHtml,
        cta: { ...orderCta(order, 'Share Login Details Now'), background: '#003BFF', color: '#FFFFFF' },
        footerHtml: `Order ${esc(order.id)} &middot; ${MARKET_FOOTER}`,
      }),
      text:
        `Your order ${order.id} was paid over 5 hours ago and the login details have not been shared. ` +
        `Share them now to avoid account restrictions: ${orderUrl(order)}`,
    });
  });
}

// Seller: paid order still has no login details shared after 24 hours. The
// caller has already incremented the seller's warning counter and may have
// suspended them.
async function sendSellerOverdueFlaggedEmail(order, { warningCount = 1, maxWarnings = 3 } = {}) {
  if (!order || !order.id) return { status: 'skipped' };
  const sellerEmail = await getUserEmail(order.sellerId);
  if (!sellerEmail) return { status: 'no_recipient' };

  return runWithIdempotency(`seller-overdue-flagged-${order.id}`, async () => {
    const title = 'Your Account Has Been Flagged';
    const bodyHtml =
      bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
      bodyP(
        `Order ${bodyStrong(esc(order.id))} for "${esc(order.listingTitle || 'your listing')}" ` +
        `has been paid for over ${bodyStrong('24 hours')} and the login details were never shared.`
      ) +
      bodyWarning(
        'Your account has been flagged for failing to deliver. Continued violations will result in a ban.'
      ) +
      bodyP(
        `This is warning ${bodyStrong(`${warningCount} of ${maxWarnings}`)} on your seller account. ` +
        (warningCount >= maxWarnings
          ? 'The account has reached the limit and is now suspended.'
          : `At ${maxWarnings} warnings the account is suspended automatically.`)
      ) +
      bodyP('Share the login details on this order immediately so the buyer can check the account.');

    return sendRaw({
      to: sellerEmail,
      subject: 'Your eHub Market account has been flagged for failing to deliver',
      html: renderMarketLayout({
        title,
        bodyHtml,
        cta: { ...orderCta(order, 'Share Login Details Now'), background: '#C8102E', color: '#FFFFFF' },
        footerHtml: `Order ${esc(order.id)} &middot; ${MARKET_FOOTER}`,
      }),
      text:
        `Your eHub Market account has been flagged for failing to deliver order ${order.id}. ` +
        `Warning ${warningCount} of ${maxWarnings}. Continued violations will result in a ban: ${orderUrl(order)}`,
    });
  });
}

// Seller: third warning — the account has just been suspended.
async function sendSellerSuspendedEmail(order) {
  if (!order || !order.id) return { status: 'skipped' };
  const sellerEmail = await getUserEmail(order.sellerId);
  if (!sellerEmail) return { status: 'no_recipient' };

  return runWithIdempotency(`seller-suspended-${order.id}`, async () => {
    const title = 'Your Seller Account Has Been Suspended';
    const bodyHtml =
      bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
      bodyWarning(
        'Your eHub Market seller account has been suspended due to repeated failure to deliver.'
      ) +
      bodyP(
        'You can no longer create new listings. Existing orders still need to be delivered, and buyers can still open disputes on them.'
      ) +
      bodyP(
        `To appeal, contact support at ${bodyStrong(SUPPORT_EMAIL)} from the email on your eHub account and include order ${bodyStrong(esc(order.id))}.`
      );

    return sendRaw({
      to: sellerEmail,
      subject: 'Your eHub Market seller account has been suspended',
      html: renderMarketLayout({
        title,
        bodyHtml,
        cta: { ...orderCta(order, 'View Your Order'), background: '#003BFF', color: '#FFFFFF' },
        footerHtml: MARKET_FOOTER,
      }),
      text:
        'Your eHub Market seller account has been suspended due to repeated failure to deliver. ' +
        `Existing orders still need to be delivered. To appeal, contact ${SUPPORT_EMAIL}.`,
    });
  });
}

// Buyer + seller: order refunded (non-dispute admin refund)
async function sendOrderRefundedEmail(order) {
  const sellerEmail = await getUserEmail(order.sellerId);
  const tasks = [];

  if (order.buyerEmail) {
    tasks.push(runWithIdempotency(`buyer-order-refunded-${order.id}`, async () => {
      const title = `Your Order Was Refunded`;
      const bodyHtml =
        bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
        bodyP(`Your payment of ${bodyStrong(formatKES(order.amount))} for "${esc(order.listingTitle || 'your order')}" is being ${bodyStrong('refunded to your payment method')}.`) +
        bodyP(`Refunds are processed manually and typically appear within a few business days. If the listing appears again in the marketplace, that is normal — the account went back on sale.`);
      return sendRaw({
        to: order.buyerEmail,
        subject: `Order Refunded`,
        html: renderLayout({
          eyebrow: 'Order Update',
          title,
          bodyHtml,
          cta: orderCta(order, 'View Your Order'),
          footnote: `Order ${order.id} · refund handled by admin.`,
        }),
        text: `Your order ${order.id} was refunded. Details: ${orderUrl(order)}`,
      });
    }));
  }

  if (sellerEmail) {
    tasks.push(runWithIdempotency(`seller-order-refunded-${order.id}`, async () => {
      const title = `Order Refunded — Listing Relisted`;
      const bodyHtml =
        bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
        bodyP(`The order "${esc(order.listingTitle || 'your listing')}" was refunded to the buyer by admin.`) +
        bodyP(`Your listing is live again in the marketplace, so it can be sold to another buyer.`);
      return sendRaw({
        to: sellerEmail,
        subject: `Order Refunded`,
        html: renderLayout({
          eyebrow: 'Order Update',
          title,
          bodyHtml,
          cta: orderCta(order, 'View Your Order'),
          footnote: `Order ${order.id} · listing relisted.`,
        }),
        text: `Order ${order.id} was refunded and your listing is live again. ${orderUrl(order)}`,
      });
    }));
  }

  await Promise.all(tasks);
}

// Dispute raised: seller alert + buyer confirmation
async function sendDisputeRaisedEmail(order) {
  if (!order) return;
  const sellerEmail = await getUserEmail(order.sellerId);
  const tasks = [];

  if (sellerEmail) {
    tasks.push(runWithIdempotency(`seller-dispute-raised-${order.id}`, async () => {
      const title = `Dispute Raised — Your Payout Is On Hold`;
      const bodyHtml =
        bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
        bodyP(`A buyer raised a dispute on "${esc(order.listingTitle || 'your listing')}".`) +
        bodyBox(bodyStrong(`Reason:`)+` ${esc(order.disputeReason || 'Not provided')}`) +
        bodyP(`The payment is ${bodyStrong('frozen in escrow')} while admin reviews the case. Reply on the order page with your side and any screenshots — the order page and its evidence are the record admin reviews.`);
      return sendRaw({
        to: sellerEmail,
        subject: `Dispute Raised — Payment On Hold`,
        html: renderLayout({
          eyebrow: 'Dispute',
          title,
          bodyHtml,
          cta: orderCta(order, 'View Order & Reply'),
          footnote: `Order ${order.id} · funds frozen until the dispute is resolved.`,
        }),
        text: `A dispute was raised on order ${order.id}. Payment is on hold. Reply in the order chat: ${orderUrl(order)}`,
      });
    }));
  }

  if (order.buyerEmail) {
    tasks.push(runWithIdempotency(`buyer-dispute-submitted-${order.id}`, async () => {
      const title = `Dispute Submitted — We're On It`;
      const bodyHtml =
        bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
        bodyP(`Your dispute on "${esc(order.listingTitle || 'your order')}" has been submitted.`) +
        bodyP(`No funds move while a dispute is open — admin will review the order page, your note and the screenshots you attached. You can add messages to the order chat at any time; they're part of the case record.`);
      return sendRaw({
        to: order.buyerEmail,
        subject: `Dispute Submitted`,
        html: renderLayout({
          eyebrow: 'Dispute',
          title,
          bodyHtml,
          cta: orderCta(order, 'View Your Order'),
          footnote: `Order ${order.id} · escrow frozen during review.`,
        }),
        text: `Your dispute on order ${order.id} was submitted. No funds move while it's being reviewed. ${orderUrl(order)}`,
      });
    }));
  }

  await Promise.all(tasks);
}

// Dispute resolved: outcome accurate to the stored resolution
async function sendDisputeResolvedEmail(order, { toRole, resolution }) {
  if (!order) return;
  const isRelease = resolution === 'release' || resolution === 'released_to_seller' || resolution === 'seller';
  const releaseKey = toRole === 'seller' ? `seller-dispute-resolved-${order.id}` : `buyer-dispute-resolved-${order.id}`;
  const recipientEmail = toRole === 'seller' ? await getUserEmail(order.sellerId) : order.buyerEmail;
  if (!recipientEmail) return;

  await runWithIdempotency(releaseKey, async () => {
    const toSeller = toRole === 'seller';
    let title, bodyHtml;
    if (toSeller) {
      if (isRelease) {
        title = `Dispute Resolved — Payout Pending`;
        bodyHtml =
          bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
          bodyP(`The dispute on "${esc(order.listingTitle || 'your listing')}" was resolved in your favour.`) +
          bodyP(`Your payment of ${bodyStrong(formatKES(order.amount))} was ${bodyStrong('released from escrow')}. Admin will process the payout to your registered payout phone.`) +
          bodyBox(`Payout is processed manually to your payout phone. Keep the number on your seller profile up to date.`);
      } else {
        title = `Dispute Resolved — Order Refunded`;
        bodyHtml =
          bodyP(`Hi ${esc(order.sellerDisplayName || 'there')},`) +
          bodyP(`The dispute on "${esc(order.listingTitle || 'your listing')}" was resolved in the buyer's favour.`) +
          bodyP(`The order was ${bodyStrong('refunded')} and your listing is live again`);
      }
    } else {
      if (isRelease) {
        title = `Dispute Resolved — Order Complete`;
        bodyHtml =
          bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
          bodyP(`Your dispute on "${esc(order.listingTitle || 'your order')}" was resolved in the seller's favour.`) +
          bodyP(`The order was completed and the payment released to the seller.`);
      } else {
        title = `Dispute Resolved — Refund Processed`;
        bodyHtml =
          bodyP(`Hi ${esc(order.buyerDisplayName || 'there')},`) +
          bodyP(`Your dispute on "${esc(order.listingTitle || 'your order')}" was resolved in your favour.`) +
          bodyP(`Your payment of ${bodyStrong(formatKES(order.amount))} is being ${bodyStrong('refunded to your payment method')}. Refunds are processed manually and typically appear within a few business days.`);
      }
    }
    return sendRaw({
      to: recipientEmail,
      subject: `Dispute Resolved`,
      html: renderLayout({
        eyebrow: 'Dispute Resolved',
        title,
        bodyHtml,
        cta: orderCta(order, 'View Your Order'),
        footnote: `Order ${order.id} · resolution recorded by eHub admin.`,
      }),
      text: `Dispute on order ${order.id} resolved (${isRelease ? 'released to seller' : 'refunded'}). ${orderUrl(order)}`,
    });
  });
}

// Friday Drop: seller notification
async function sendFridayDropEmail(drop, sellerEmail, { live }) {
  if (!drop || !sellerEmail) return;
  const key = live ? `friday-drop-live-${drop.id}` : `friday-drop-scheduled-${drop.id}`;
  await runWithIdempotency(key, async () => {
    const title = live
      ? `Your Drop Is LIVE — "${esc(drop.title || 'your account')}"`
      : `Drop Scheduled — "${esc(drop.title || 'your account')}"`;
    const bodyHtml = live
      ? bodyP(`Hi ${esc(drop.sellerName || 'there')},`) +
        bodyP(`Your Friday Drop ${bodyStrong('is live right now')} on the eHub Kenya marketplace. Buyers can see it at ${bodyStrong(`${esc(drop.dropPrice || 0)} drop price`)} for the rest of today.`) +
        bodyP(`Sold? Complete the order from your seller dashboard exactly like a normal sale.`)
      : bodyP(`Hi ${esc(drop.sellerName || 'there')},`) +
        bodyP(`Your Friday Drop for "${esc(drop.title || 'your account')}" at ${bodyStrong(`${esc(drop.dropPrice || 0)} drop price`)} was submitted and ${bodyStrong('scheduled')}.`) +
        bodyP(`It goes live on the marketplace on ${bodyStrong(`Friday, ${esc(drop.fridayDateISO || '')}`)} (local East Africa time).`) +
        bodyP(`It will appear in the marketplace once approved by admin.`);
    return sendRaw({
      to: sellerEmail,
      subject: live ? `Your Drop Is Live` : `Friday Drop Scheduled`,
      html: renderLayout({
        eyebrow: 'Friday Drops',
        title,
        bodyHtml,
        cta: {
          url: `${FRONTEND_URL}/friday-drops`,
          label: live ? 'View Live Drop' : 'View Friday Drops',
        },
        footnote: `Drop ${drop.id} · ${esc(drop.fridayDateISO || '')}`,
      }),
      text: `Friday Drop ${live ? 'is live now' : `scheduled for Friday ${drop.fridayDateISO}`}. ${FRONTEND_URL}/friday-drops`,
    });
  });
}

// Seller approved — welcome email. Called by the admin approval route only
// after both Firestore writes have persisted. Idempotent per seller uid.
async function sendSellerApprovedEmail({ uid, sellerName } = {}) {
  if (!uid) return { status: 'skipped' };
  const sellerEmail = await getUserEmail(uid);
  if (!sellerEmail) {
    logger.warn(`seller-approved email skipped (no email on user ${uid})`);
    return { status: 'skipped' };
  }

  const key = `seller-approved-${uid}`;
  return runWithIdempotency(key, async () => {
    const sectionTitle = (text) =>
      `<p style="margin:20px 0 8px;font-size:15px;font-weight:700;color:#003BFF;">${esc(text)}</p>`;

    const stepRows = HOW_IT_WORKS_STEPS.map((step, index) => `
      <tr>
        <td width="32" valign="top" style="padding:0 10px 10px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td width="22" height="22" align="center" valign="middle" style="background:#003BFF;border-radius:6px;color:#FFF100;font-size:11px;font-weight:700;">${index + 1}</td>
          </tr></table>
        </td>
        <td valign="top" style="padding:0 0 10px;">
          <p style="margin:0 0 2px;font-size:13.5px;font-weight:700;color:#111111;">${esc(step.title)}</p>
          <p style="margin:0;font-size:13px;line-height:1.5;color:#4B5563;">${esc(step.body)}</p>
        </td>
      </tr>`).join('');

    const feePercent = await getPlatformFeePercent();
    const rules = [...SELLER_RULES, feeRule(feePercent)];
    const ruleItems = rules
      .map((rule) => `<li style="margin-bottom:6px;">${esc(rule)}</li>`)
      .join('');

    const bodyHtml =
      bodyP(`Hi ${esc(sellerName || 'there')},`) +
      bodyP(esc(CONGRATULATIONS)) +
      sectionTitle('How it works') +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 4px;">${stepRows}</table>` +
      sectionTitle('Seller Rules') +
      `<ul style="margin:0 0 8px;padding-left:20px;font-size:13.5px;line-height:1.6;color:#374151;">${ruleItems}</ul>` +
      sectionTitle('Your first payout') +
      bodyP(esc(FIRST_PAYOUT_COPY));

    const transferRoomUrl = `${FRONTEND_URL}/transfer-room`;
    const textLines = [
      `Hi ${sellerName || 'there'},`,
      CONGRATULATIONS,
      '',
      'How it works:',
      ...HOW_IT_WORKS_STEPS.map((step, i) => `${i + 1}. ${step.title} — ${step.body}`),
      '',
      'Seller Rules:',
      ...rules.map((rule) => `- ${rule}`),
      '',
      'Your first payout:',
      FIRST_PAYOUT_COPY,
      '',
      `Start Selling Now: ${transferRoomUrl}`,
      `Questions? Contact admin on WhatsApp: ${WHATSAPP_URL}`,
    ];

    return sendRaw({
      to: sellerEmail,
      subject: WELCOME_SUBJECT,
      html: renderMarketLayout({
        title: "You're approved as an eHub Market Seller!",
        bodyHtml,
        cta: { url: transferRoomUrl, label: 'Start Selling Now' },
        footerHtml: `Questions? Contact admin on <a href="${WHATSAPP_URL}" style="color:#003BFF;text-decoration:underline;">WhatsApp</a> &middot; ${MARKET_FOOTER}`,
      }),
      text: textLines.join('\n'),
    });
  });
}

// Seller: the admin has sent the manual M-Pesa payout. Called by the
// payout-paid route only after the order write succeeds. Idempotent per order.
async function sendSellerPayoutSentEmail({
  uid,
  orderId,
  amount,
  last4,
  message,
  sellerName = '',
  listingTitle = '',
} = {}) {
  if (!uid || !orderId) return { status: 'skipped' };
  const sellerEmail = await getUserEmail(uid);
  if (!sellerEmail) {
    logger.warn(`seller-payout-sent email skipped (no email on user ${uid})`);
    return { status: 'skipped' };
  }

  const copy = message || buildPayoutSentMessage({ amount, last4 });
  return runWithIdempotency(`seller-payout-sent-${orderId}`, async () => {
    return sendRaw({
      to: sellerEmail,
      subject: PAYOUT_SENT_SUBJECT,
      html: renderMarketLayout({
        title: 'Your payout has been sent',
        bodyHtml:
          bodyP(`Hi ${esc(sellerName || 'there')},`) +
          bodyP(esc(copy)) +
          bodyBox('Payouts are sent manually by admin to the M-Pesa number registered on your eHub Market account.'),
        cta: { url: `${FRONTEND_URL}/transfer-room`, label: 'Open Transfer Room' },
        footerHtml: `Order ${esc(orderId)}${listingTitle ? ` · ${esc(listingTitle)}` : ''} &middot; ${MARKET_FOOTER}`,
      }),
      text: `${copy}\nOpen your Transfer Room: ${FRONTEND_URL}/transfer-room`,
    });
  });
}

// Seller: their application was not approved. Uses the exact admin copy.
async function sendSellerDeclinedEmail({ uid, email, sellerName = '' } = {}) {
  const recipient = email || (uid ? await getUserEmail(uid) : null);
  if (!recipient) {
    logger.warn(`seller-declined email skipped (no email on user ${uid || 'unknown'})`);
    return { status: 'skipped' };
  }

  const key = `seller-declined-${uid || recipient}`;
  return runWithIdempotency(key, async () => {
    const message =
      'Your seller application was not approved at this time. Contact admin on WhatsApp for more information.';
    return sendRaw({
      to: recipient,
      subject: 'eHub Market: Seller Application Update',
      html: renderMarketLayout({
        title: 'Seller Application Update',
        bodyHtml:
          bodyP(`Hi ${esc(sellerName || 'there')},`) +
          bodyP(esc(message)),
        cta: { url: 'https://wa.me/254713079528', label: 'Contact Admin on WhatsApp' },
        footerHtml: MARKET_FOOTER,
      }),
      text: `${message}\nWhatsApp: https://wa.me/254713079528`,
    });
  });
}

// Seller: marketplace admin marked the manual M-Pesa payout as paid.
async function sendMarketplacePayoutSentEmail({
  uid,
  orderId,
  amount,
  last4,
  sellerName = '',
} = {}) {
  if (!uid || !orderId) return { status: 'skipped' };
  const sellerEmail = await getUserEmail(uid);
  if (!sellerEmail) {
    logger.warn(`marketplace-payout-sent email skipped (no email on user ${uid})`);
    return { status: 'skipped' };
  }

  const key = `seller-payout-sent-marketplace-${orderId}`;
  return runWithIdempotency(key, async () => {
    const message =
      `Your payout of ${formatKES(amount)} has been sent to your M-Pesa number ending in ` +
      `${last4 || '****'}. If you do not receive it within 10 minutes, contact admin on WhatsApp.`;
    return sendRaw({
      to: sellerEmail,
      subject: 'eHub Market: Your payout has been sent',
      html: renderMarketLayout({
        title: 'Your payout has been sent',
        bodyHtml:
          bodyP(`Hi ${esc(sellerName || 'there')},`) +
          bodyP(esc(message)),
        cta: { url: `${FRONTEND_URL}/transfer-room`, label: 'Open Transfer Room' },
        footerHtml: `Order ${esc(orderId)} &middot; ${MARKET_FOOTER}`,
      }),
      text: `${message}\nOpen your Transfer Room: ${FRONTEND_URL}/transfer-room`,
    });
  });
}

// Admin -> buyer/seller support message sent from either dashboard's
// "Message" modal. Always branded as eHub Market Support and idempotent per
// stored adminMessages document, so retries can never send twice.
async function sendAdminSupportMessageEmail({
  messageId,
  uid,
  to,
  name = '',
  body = '',
  orderId = null,
  orderShortId = '',
  recipientRole = 'buyer',
} = {}) {
  const recipient = to || (uid ? await getUserEmail(uid) : null);
  if (!recipient) {
    logger.warn(`admin-support-message email skipped (no email on user ${uid || 'unknown'})`);
    return { status: 'skipped' };
  }
  if (!body) return { status: 'skipped' };

  const key = `admin-support-message-${messageId || `${uid}-${Date.now()}`}`;
  const cleanText = String(body);
  const safeHtml = esc(cleanText).replace(/\n/g, '<br>');
  const orderRef = orderId ? String(orderId) : '';
  const shortRef = orderShortId || (orderRef ? orderRef.slice(0, 8).toUpperCase() : '');
  const ctaUrl = orderRef ? `${FRONTEND_URL}/orders/${orderRef}` : `${FRONTEND_URL}/inbox`;
  const ctaLabel = orderRef ? 'Open your order' : 'Open your Inbox';

  return runWithIdempotency(key, async () => {
    const intro = orderRef
      ? recipientRole === 'seller'
        ? 'eHub Market Support sent you a message about your seller account.'
        : `eHub Market Support sent you a message about order #${shortRef}.`
      : 'eHub Market Support sent you a message.';

    return sendRaw({
      to: recipient,
      subject: 'Message from eHub Market Support',
      html: renderMarketLayout({
        title: 'You have a message from eHub Market Support',
        bodyHtml:
          bodyP(`Hi ${esc(name || 'there')},`) +
          bodyP(esc(intro)) +
          bodyBox(`<span style="white-space:pre-wrap;">${safeHtml}</span>`) +
          bodyP(
            `You can read this message and mark it as read in your eHub Inbox. ` +
              `To reply, use the Reply to support WhatsApp button on the page.`
          ),
        cta: { url: ctaUrl, label: ctaLabel },
        footerHtml:
          `Need help? <a href="${WHATSAPP_URL}" style="color:#003BFF;text-decoration:underline;">Chat with eHub Support on WhatsApp</a> &middot; ${MARKET_FOOTER}`,
      }),
      text:
        `Message from eHub Market Support\n\n${cleanText}\n\n` +
        `${orderRef ? `Order #${shortRef}\n` : ''}` +
        `${ctaLabel}: ${ctaUrl}\n` +
        `Reply to support on WhatsApp: ${WHATSAPP_URL}`,
    });
  });
}

// Simple test email (admin-only).
async function sendTestEmail(to) {
  if (!resend) return { status: 'not_configured' };
  const key = `test-email-${to}-${Date.now()}`;
  return runWithIdempotency(key, async () => {
    return sendRaw({
      to,
      subject: `eHub Kenya test email`,
      html: renderLayout({
        eyebrow: 'Configuration Test',
        title: 'Email delivery is working',
        bodyHtml: bodyP(`This is a test email from eHub Kenya. If you can read this, Resend delivery with sender <strong>${esc(FROM)}</strong> is configured correctly.`),
        footnote: 'Send a test email from your Command Center → Email settings.',
      }),
      text: 'eHub Kenya test email — Resend delivery works.',
    });
  });
}

module.exports = {
  sendEmail,
  sendBuyerPaymentConfirmedEmail,
  sendSellerPaymentReceivedEmail,
  sendSellerApprovedEmail,
  sendSellerDeclinedEmail,
  sendMarketplacePayoutSentEmail,
  sendAdminSupportMessageEmail,
  sendSellerPayoutSentEmail,
  sendSellerCredentialsSubmittedEmail,
  sendBuyerCredentialsReadyEmail,
  sendBuyerHandoverDoneEmail,
  sendOrderCompletedEmail,
  sendAdminPayoutRequiredEmail,
  sendOrderRefundedEmail,
  sendSellerOverdueReminderEmail,
  sendSellerOverdueFlaggedEmail,
  sendSellerSuspendedEmail,
  sendDisputeRaisedEmail,
  sendDisputeResolvedEmail,
  sendFridayDropEmail,
  sendTestEmail,
  getUserEmail,
};