import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  CheckCircle,
  CreditCard,
  MessageSquare,
  Scale,
  Search,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import Seo from '../../components/common/Seo';
import { SUPPORT_EMAIL, WHATSAPP_LINK } from '../../utils/site';

const PAGE_TITLE = 'How eHub Market Works | M-Pesa Escrow and Handover';
const PAGE_DESCRIPTION =
  'See how buying an eFootball account works on eHub Market: pay by M-Pesa, payment held in escrow, handover on WhatsApp, a 30-minute checking window, then the seller is paid.';

const steps = [
  {
    icon: Search,
    title: 'Browse approved sellers',
    desc: 'Find an eFootball account on the Browse page. Every seller listing on eHub Market has been approved by an admin after submitting a seller application.',
  },
  {
    icon: CreditCard,
    title: 'Pay by M-Pesa',
    desc: 'Tap Buy Now and enter your M-Pesa number at checkout. Checkout uses M-Pesa STK Push through ZetuPay; approve the prompt on your phone to pay the listed price.',
  },
  {
    icon: ShieldCheck,
    title: 'eHub holds the payment',
    desc: 'After payment is confirmed, eHub holds the money in escrow. The seller is not paid yet.',
  },
  {
    icon: MessageSquare,
    title: 'Handover with the buyer on WhatsApp',
    desc: 'Once payment is confirmed, the order page shows the buyer and seller each other\'s WhatsApp contact. The seller shares the login details with the buyer on WhatsApp and helps with any Konami code sent to the seller\'s email.',
  },
  {
    icon: Smartphone,
    title: '30 minutes to check the account',
    desc: 'When the seller taps Handover done, the buyer has a 30-minute window on the order page to tap Confirm, all good or Report a problem. The buyer changes the email and password during this handover.',
  },
  {
    icon: CheckCircle,
    title: 'The seller is paid',
    desc: 'If the buyer confirms, or the 30-minute window ends without a problem report, the order completes and the admin processes the seller payout to the M-Pesa number on the seller profile.',
  },
];

export default function HowItWorksPage() {
  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-konami-light-gray animate-fade-in">
      <Seo title={PAGE_TITLE} description={PAGE_DESCRIPTION} path="/how-it-works" />

      <section className="px-4 py-10 md:py-16" style={{ background: 'linear-gradient(135deg, #001450 0%, #003BFF 100%)' }}>
        <div className="max-w-4xl mx-auto text-center">
          <p
            className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-heading font-bold uppercase tracking-[0.18em] mb-4"
            style={{ background: 'rgba(255,241,0,0.14)', color: '#FFF100', border: '1px solid rgba(255,241,0,0.45)' }}
          >
            <ShieldCheck size={14} /> How eHub Market works
          </p>
          <h1 className="font-heading text-3xl sm:text-4xl md:text-5xl font-extrabold text-white uppercase leading-tight">
            How It Works
          </h1>
          <p className="mt-4 max-w-2xl mx-auto text-base leading-relaxed" style={{ color: 'rgba(255,255,255,0.8)' }}>
            Pay by M-Pesa, let eHub hold the payment in escrow, complete the handover on WhatsApp, check the account for
            30 minutes, then the seller is paid.
          </p>
        </div>
      </section>

      <section className="px-4 py-10 md:py-16">
        <div className="max-w-3xl mx-auto">
          <div className="space-y-4">
            {steps.map((step, i) => (
              <div key={step.title} className="flex gap-4 rounded-2xl bg-white p-5 border border-konami-mid-gray">
                <div className="flex flex-col items-center shrink-0">
                  <div className="w-11 h-11 rounded-full flex items-center justify-center" style={{ background: '#003BFF' }}>
                    <step.icon size={19} className="text-white" />
                  </div>
                  {i < steps.length - 1 && (
                    <div className="w-0.5 flex-1 mt-2" style={{ background: '#E5E7EB' }} />
                  )}
                </div>
                <div className="pb-1 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#003BFF' }}>
                    Step {i + 1}
                  </p>
                  <h2 className="font-heading text-lg md:text-xl font-bold mt-0.5" style={{ color: '#001450' }}>
                    {step.title}
                  </h2>
                  <p className="text-sm text-konami-text-muted leading-relaxed mt-1.5">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 py-10 md:py-14 bg-white border-t border-konami-mid-gray">
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-2xl p-6 border border-konami-mid-gray bg-white">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#003BFF', color: '#FFFFFF' }}>
              <BadgeCheck size={20} />
            </span>
            <h2 className="font-heading text-xl font-extrabold mt-4" style={{ color: '#001450' }}>
              Seller approval
            </h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              Sellers apply from their dashboard. An admin reviews the application and approves or declines it before
              the seller can list accounts in the Transfer Room. Approval controls who can list; it is not a guarantee
              of an account&apos;s condition.
            </p>
          </div>

          <div className="rounded-2xl p-6 border border-konami-mid-gray bg-white">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#003BFF', color: '#FFFFFF' }}>
              <Scale size={20} />
            </span>
            <h2 className="font-heading text-xl font-extrabold mt-4" style={{ color: '#001450' }}>
              Disputes and admin contact
            </h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              If the account does not work or does not match the listing, report a problem from the order page during
              the 30-minute checking window. The seller can reply with screenshots and an admin reviews the evidence
              before ruling. Payment stays held until the dispute is resolved.
            </p>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="font-bold hover:underline" style={{ color: '#003BFF' }}>
                {SUPPORT_EMAIL}
              </a>
              <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer" className="font-bold hover:underline" style={{ color: '#003BFF' }}>
                WhatsApp +254 713 079 528
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="px-4 py-10 md:py-14">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="font-heading text-2xl md:text-3xl font-extrabold" style={{ color: '#001450' }}>
            Questions about escrow, fees or seller approval?
          </h2>
          <p className="text-sm text-konami-text-muted mt-2">
            Read the FAQ or see the full details on the About page.
          </p>
          <div className="mt-5 flex flex-col sm:flex-row justify-center gap-3">
            <Link to="/faq" className="btn-primary text-sm">Read the FAQ</Link>
            <Link to="/about" className="btn-blue text-sm">About eHub Market</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
