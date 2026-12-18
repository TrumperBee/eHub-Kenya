import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import FeedbackModal from '../../components/common/FeedbackModal';

const categories = [
  {
    title: 'Buying',
    questions: [
      { q: 'How do I buy an account?', a: 'Browse listings, click "Buy Now" on your preferred account, pay securely via M-Pesa STK Push (approve the prompt on your phone), then chat with the seller on WhatsApp from your order page. The seller shares the login and you change the email and password.' },
      { q: 'Is my payment secure?', a: 'Yes. Payments are processed by ZetuPay via M-Pesa STK Push and held in escrow until you tap "Confirm, all good" or the 30-minute check window ends without a problem report.' },
      { q: 'What if I don\'t receive the account?', a: 'If the seller does not share the login within 5 hours, you can report a problem from your order page and our team will investigate.' },
      { q: 'Can I get a refund?', a: 'If the seller fails to share the login or the account does not match the listing description, you can report a problem with screenshots and our team will review it for a refund.' },
      { q: 'How do I confirm the handover?', a: 'Once you have logged in and changed the email and password, tell the seller to tap "Handover done". You then have 30 minutes on your order page to tap "Confirm, all good" to release the funds, or "Report a problem" if something is wrong.' },
    ],
  },
  {
    title: 'Selling',
    questions: [
      { q: 'How do I become a seller?', a: 'Submit a seller application from your dashboard. Our team will review and approve your application within 24-48 hours.' },
      { q: 'How do I list an account?', a: 'Once approved, access the Transfer Room and click "Create Listing". Fill in the account details, add photos, and set your price.' },
      { q: 'When do I get paid?', a: 'Once the buyer taps "Confirm, all good" (or the 30-minute check window ends without a problem report), the order completes and our admin processes your payout to the payout phone number on your profile (typically within 24-48 hours).' },
      { q: 'What if a buyer disputes?', a: 'If a buyer reports a problem, our team reviews the evidence from both sides, including the handover stage timestamps. Funds are held until the dispute is resolved.' },
      { q: 'Can I remove my listing?', a: 'Yes. You can pause or remove your listing anytime from the Transfer Room.' },
    ],
  },
  {
    title: 'Payments',
    questions: [
      { q: 'What payment methods are accepted?', a: 'M-Pesa is the accepted payment method. At checkout you enter your M-Pesa number and approve the STK Push prompt on your phone.' },
      { q: 'How does the escrow system work?', a: 'When you pay, funds are held securely in escrow. They are only released to the seller once you tap "Confirm, all good" or the 30-minute check window ends without a problem report.' },
      { q: 'How long does payment take?', a: 'M-Pesa STK Push payments via ZetuPay are confirmed within seconds once you approve the prompt.' },
      { q: 'What if my payment fails?', a: 'If a payment fails or is cancelled, no money is taken. You can simply try again from the listing page. If you were charged but the order did not update, contact support.' },
      { q: 'Are there any hidden fees?', a: 'No hidden fees. The price you see is the price you pay. There are no extra charges on top of the listed price.' },
    ],
  },
  {
    title: 'Safety',
    questions: [
      { q: 'How do you verify sellers?', a: 'All sellers go through an application review process. We verify their identity and ensure they have a track record of successful sales.' },
      { q: 'What is escrow protection?', a: 'Escrow means your payment is held securely until you tap "Confirm, all good" or the 30-minute check window ends without a problem report. This prevents fraud.' },
      { q: 'Can I report a suspicious listing?', a: 'Yes. Use the report button on any listing or contact our support team directly.' },
      { q: 'How do you handle disputes?', a: 'Our admin team reviews the buyer\'s reason and screenshots, the seller\'s replies, the handover stage timestamps, payment records and chat messages to make a fair decision.' },
      { q: 'Is my personal information safe?', a: 'Yes. We use Firebase Authentication and Firestore security rules to protect your data. Your WhatsApp number is only shared with the buyer or seller after payment is confirmed.' },
    ],
  },
];

function FAQItem({ question, answer, open, onToggle }) {
  return (
    <div className="border border-konami-mid-gray rounded-xl overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between p-4 text-left bg-white hover:bg-konami-light-gray transition-colors"
      >
        <span className="text-sm font-medium text-konami-text pr-4">{question}</span>
        {open ? (
          <ChevronUp size={16} className="text-konami-text-muted shrink-0" />
        ) : (
          <ChevronDown size={16} className="text-konami-text-muted shrink-0" />
        )}
      </button>
      {open && (
        <div className="px-4 pb-4 bg-white animate-fade-in">
          <p className="text-sm text-konami-text-muted leading-relaxed">{answer}</p>
        </div>
      )}
    </div>
  );
}

export default function FAQPage() {
  const [openCategory, setOpenCategory] = useState(0);
  const [openQuestions, setOpenQuestions] = useState({});
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const toggleQuestion = (catIdx, qIdx) => {
    setOpenQuestions(prev => ({
      ...prev,
      [`${catIdx}-${qIdx}`]: !prev[`${catIdx}-${qIdx}`],
    }));
  };

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-16 pb-20 md:pb-0 min-h-screen bg-konami-light-gray animate-fade-in">
      <section className="py-10 md:py-16">
        <div className="max-w-3xl mx-auto px-4">
          <div className="text-center mb-10">
            <h1 className="font-heading text-4xl font-extrabold text-konami-text mb-4">Frequently Asked Questions</h1>
            <p className="text-konami-text-muted">Everything you need to know about buying and selling on eFootball Hub Kenya</p>
          </div>

          <div className="flex flex-wrap justify-center gap-2 mb-8">
            {categories.map((cat, i) => (
              <button
                key={i}
                onClick={() => { setOpenCategory(i); setOpenQuestions({}); }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                  openCategory === i
                    ? 'bg-konami-blue text-white'
                    : 'bg-white text-konami-text-muted hover:text-konami-text border border-konami-mid-gray'
                }`}
              >
                {cat.title}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {categories[openCategory].questions.map((faq, i) => (
              <FAQItem
                key={i}
                question={faq.q}
                answer={faq.a}
                open={openQuestions[`${openCategory}-${i}`]}
                onToggle={() => toggleQuestion(openCategory, i)}
              />
            ))}
          </div>

          <div className="mt-10 rounded-2xl bg-white p-6 sm:p-8 text-center shadow-sm border border-konami-mid-gray">
            <h2 className="font-heading text-xl font-extrabold text-konami-text mb-2">
              Didn't find what you needed?
            </h2>
            <p className="text-sm text-konami-text-muted mb-5 max-w-lg mx-auto">
              Tell us what is missing, confusing or broken. Every message is read by the team.
            </p>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="inline-flex items-center gap-2 rounded-full px-6 py-3 font-heading text-sm font-bold uppercase tracking-wide transition-colors"
              style={{ background: '#003BFF', color: '#FFFFFF' }}
            >
              Send Feedback
            </button>
          </div>
        </div>
      </section>

      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
    </div>
  );
}
