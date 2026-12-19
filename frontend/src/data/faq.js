// Single source of truth for the visible FAQ page and its FAQPage JSON-LD.
// Every answer below is rendered verbatim on /faq.
export const FAQ_CATEGORIES = [
  {
    title: 'Buying',
    questions: [
      {
        q: 'How do I buy an eFootball account?',
        a: 'Browse listings and open the account you want. Tap Buy Now, enter your M-Pesa number at checkout and approve the M-Pesa STK Push prompt on your phone. After payment is confirmed, your order page shows the seller\'s WhatsApp contact so you can arrange the handover. The seller shares the login details with you on WhatsApp, and you change the email and password.',
      },
      {
        q: 'How does M-Pesa escrow work?',
        a: 'You pay by M-Pesa STK Push through ZetuPay. eHub holds the payment after it is confirmed; the seller is not paid immediately. The seller hands over the account with you on WhatsApp. Once the seller marks handover done, you have a 30-minute window to confirm the account works or report a problem from your order page. If you confirm, or the 30-minute window ends without a problem report, the order completes and the seller is paid.',
      },
      {
        q: 'What should I do if the account does not work?',
        a: 'Report a problem from your order page during the 30-minute checking window. Add a reason, a note and up to 3 screenshots. The seller can reply with evidence, and an admin reviews the handover timestamps, payment records, chat messages and both sides\' screenshots before ruling. You can also contact support at ochiengv250@gmail.com or WhatsApp +254713079528.',
      },
      {
        q: 'Can I get a refund?',
        a: 'If the seller does not share the login or the account does not match the listing, report a problem from your order page. The payment stays held while an admin reviews the evidence. If the admin rules for the buyer, the order is refunded. If the admin rules for the seller, the payment is released to the seller.',
      },
      {
        q: 'What happens after the seller hands over the login?',
        a: 'Log in, change the email and password, then tell the seller to tap Handover done. You then have 30 minutes on your order page to tap Confirm, all good or Report a problem. If you do not respond within 30 minutes, the order completes automatically.',
      },
    ],
  },
  {
    title: 'Selling',
    questions: [
      {
        q: 'How are sellers approved?',
        a: 'Create an account and submit a seller application from your dashboard. An admin reviews the application and approves or declines it. Only approved sellers can list accounts in the Transfer Room.',
      },
      {
        q: 'How do I list an account?',
        a: 'Once approved, open the Transfer Room and click Create Listing. Add the account details and photos, set your price, and publish the listing.',
      },
      {
        q: 'When do I get paid?',
        a: 'After the buyer taps Confirm, all good or the 30-minute checking window ends without a problem report, the order completes. The admin processes the seller payout to the M-Pesa number on the seller\'s profile.',
      },
      {
        q: 'What if a buyer reports a problem?',
        a: 'If a buyer reports a problem, the payment stays held while an admin reviews the buyer\'s reason and screenshots, the seller\'s replies, handover timestamps and chat messages. The admin then rules for the buyer or the seller.',
      },
      {
        q: 'Can I remove my listing?',
        a: 'Yes. You can remove your listing from the Transfer Room when it has no ongoing orders. Listings with an ongoing order cannot be removed until that order is finished.',
      },
    ],
  },
  {
    title: 'Payments',
    questions: [
      {
        q: 'What are the platform fees?',
        a: 'The buyer pays the listed price shown at checkout; no extra platform fee is added for the buyer. A seller platform fee may be set as a percentage of the sale and is deducted from the seller payout. The current rate is shown in the seller dashboard, and when the rate is 0% the seller receives the full sale amount.',
      },
      {
        q: 'What payment methods are accepted?',
        a: 'M-Pesa is the payment method. At checkout you enter your M-Pesa number and approve the STK Push prompt on your phone.',
      },
      {
        q: 'How long does payment take?',
        a: 'M-Pesa STK Push payments are confirmed after you approve the prompt on your phone. If the prompt does not arrive or you do not approve it, the order is not marked as paid.',
      },
      {
        q: 'What if my payment fails?',
        a: 'If a payment fails or is cancelled, the order is not marked as paid. You can try again from the listing page. If you were charged but the order did not update, contact support at ochiengv250@gmail.com or WhatsApp +254713079528.',
      },
    ],
  },
  {
    title: 'Trust & Support',
    questions: [
      {
        q: 'How do you handle disputes?',
        a: 'Our admin team reviews the buyer\'s reason and screenshots, the seller\'s replies, handover stage timestamps, payment records and chat messages, then rules for the buyer or the seller. You can reach the admin team at ochiengv250@gmail.com or WhatsApp +254713079528.',
      },
      {
        q: 'Who operates eHub Market?',
        a: 'eHub Market is operated by Victor Ochieng under AEGIS Labs, an independent innovation studio based in Nairobi, Kenya. The platform launched in June 2026.',
      },
      {
        q: 'Is my personal information safe?',
        a: 'The platform uses Firebase Authentication and Firestore security rules to protect account data. Your WhatsApp number is shared with the buyer or seller only after payment is confirmed.',
      },
      {
        q: 'How can I report a suspicious listing?',
        a: 'Contact support at ochiengv250@gmail.com or WhatsApp +254713079528 with the listing link and what looks suspicious.',
      },
    ],
  },
];
