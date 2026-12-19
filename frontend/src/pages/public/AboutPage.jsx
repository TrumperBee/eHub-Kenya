import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  CheckCircle,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  Scale,
  ShieldCheck,
  Smartphone,
  UserRound,
} from 'lucide-react';
import Seo from '../../components/common/Seo';
import {
  LAUNCH_LABEL,
  OPERATOR_LOCATION,
  OPERATOR_NAME,
  OPERATOR_STUDIO,
  SOCIAL_LINKS,
  SUPPORT_EMAIL,
  WHATSAPP_LINK,
  WHATSAPP_NUMBER,
} from '../../utils/site';

const PAGE_TITLE = 'About eHub Market | Escrow, Seller Approval and Support in Kenya';
const PAGE_DESCRIPTION =
  'eHub Market is operated by Victor Ochieng under AEGIS Labs in Nairobi, Kenya. See how M-Pesa escrow works, how sellers are approved, and how disputes are handled.';

const ESCROW_STEPS = [
  {
    title: 'Buyer pays by M-Pesa',
    body: 'The buyer chooses an account and pays the listed price at checkout by M-Pesa STK Push through ZetuPay.',
  },
  {
    title: 'eHub holds the payment',
    body: 'After the payment is confirmed, eHub holds the money. The seller is not paid at this point.',
  },
  {
    title: 'Seller hands over on WhatsApp',
    body: 'The order page gives the buyer and seller each other\'s WhatsApp contact after payment. The seller shares the account login details with the buyer on WhatsApp and helps the buyer sign in.',
  },
  {
    title: 'Buyer checks for 30 minutes',
    body: 'Once the seller taps Handover done, the buyer has a 30-minute window on the order page to tap Confirm, all good or Report a problem.',
  },
  {
    title: 'Seller is paid',
    body: 'If the buyer confirms, or the 30-minute window ends without a problem report, the order completes and the admin sends the seller payout to the M-Pesa number on the seller profile. If a problem is reported, the payment stays held until an admin resolves the dispute.',
  },
];

const SOCIAL_LABELS = {
  GitHub: 'GitHub',
  LinkedIn: 'LinkedIn',
  Instagram: 'Instagram',
};

export default function AboutPage() {
  const profileLinks = SOCIAL_LINKS.filter((link) => SOCIAL_LABELS[link.label]);

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-white animate-fade-in">
      <Seo title={PAGE_TITLE} description={PAGE_DESCRIPTION} path="/about" />

      <section className="px-4 py-12 md:py-20" style={{ background: 'linear-gradient(135deg, #001450 0%, #003BFF 100%)' }}>
        <div className="max-w-5xl mx-auto">
          <p
            className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-heading font-bold uppercase tracking-[0.18em] mb-5"
            style={{ background: 'rgba(255,241,0,0.14)', color: '#FFF100', border: '1px solid rgba(255,241,0,0.45)' }}
          >
            <Globe size={14} /> About eHub Market
          </p>
          <h1 className="font-heading text-3xl sm:text-4xl md:text-5xl font-extrabold text-white uppercase leading-tight break-words">
            An eFootball account marketplace built in Nairobi
          </h1>
          <p className="mt-5 max-w-3xl text-base md:text-lg leading-relaxed" style={{ color: 'rgba(255,255,255,0.8)' }}>
            eHub Market is a marketplace where approved sellers list eFootball accounts and buyers pay by M-Pesa.
            Payment is held in escrow until the buyer confirms the account works or the 30-minute checking window
            ends without a problem report.
          </p>
          <div className="mt-7 flex flex-col sm:flex-row gap-3">
            <Link to="/browse" className="btn-primary text-center text-sm">Browse Accounts</Link>
            <Link to="/how-it-works" className="btn-secondary text-center text-sm !border-white/50 !text-white">
              See How It Works
            </Link>
          </div>
        </div>
      </section>

      <section className="px-4 py-12 md:py-16" style={{ background: '#FFFFFF' }}>
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-2xl p-6 border border-konami-mid-gray bg-white">
            <UserRound size={22} style={{ color: '#003BFF' }} />
            <h2 className="font-heading text-lg font-extrabold mt-3" style={{ color: '#001450' }}>Who operates eHub Market</h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              eHub Market is operated by {OPERATOR_NAME} under {OPERATOR_STUDIO}, an independent innovation studio.
            </p>
          </div>
          <div className="rounded-2xl p-6 border border-konami-mid-gray bg-white">
            <MapPin size={22} style={{ color: '#003BFF' }} />
            <h2 className="font-heading text-lg font-extrabold mt-3" style={{ color: '#001450' }}>Where we are</h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              {OPERATOR_LOCATION}. We support buyers and sellers across Kenya.
            </p>
          </div>
          <div className="rounded-2xl p-6 border border-konami-mid-gray bg-white">
            <CheckCircle size={22} style={{ color: '#003BFF' }} />
            <h2 className="font-heading text-lg font-extrabold mt-3" style={{ color: '#001450' }}>When we launched</h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              eHub Market launched in {LAUNCH_LABEL}.
            </p>
          </div>
        </div>
      </section>

      <section id="how-escrow-works" className="px-4 py-12 md:py-16 bg-konami-light-gray scroll-mt-20">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-start gap-3 mb-3">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#003BFF', color: '#FFFFFF' }}>
              <ShieldCheck size={20} />
            </span>
            <div>
              <h2 className="font-heading text-2xl md:text-3xl font-extrabold" style={{ color: '#001450' }}>
                How escrow works
              </h2>
              <p className="text-sm text-konami-text-muted mt-1">
                The same five-step flow shown on every order page.
              </p>
            </div>
          </div>

          <ol className="mt-7 space-y-4">
            {ESCROW_STEPS.map((step, index) => (
              <li key={step.title} className="rounded-2xl bg-white p-5 border border-konami-mid-gray flex items-start gap-4">
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-heading font-extrabold text-sm"
                  style={{ background: '#FFF100', color: '#111111' }}
                >
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="font-heading text-base md:text-lg font-bold" style={{ color: '#001450' }}>{step.title}</h3>
                  <p className="text-sm text-konami-text-muted leading-relaxed mt-1">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-6 rounded-2xl p-4 flex items-start gap-3" style={{ background: '#FFFFFF', border: '1px solid rgba(0,59,255,0.2)' }}>
            <Smartphone size={18} className="shrink-0 mt-0.5" style={{ color: '#003BFF' }} />
            <p className="text-xs text-konami-text-muted leading-relaxed">
              Escrow covers the payment flow described above. It is not an insurance policy or a guarantee that an
              account will never have a problem. If something goes wrong during the checking window, report it and an
              admin will review the evidence before any money is released.
            </p>
          </div>
        </div>
      </section>

      <section id="seller-approval" className="px-4 py-12 md:py-16 bg-white scroll-mt-20">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl p-6 md:p-7 border border-konami-mid-gray">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#003BFF', color: '#FFFFFF' }}>
              <BadgeCheck size={20} />
            </span>
            <h2 className="font-heading text-2xl font-extrabold mt-4" style={{ color: '#001450' }}>
              Seller approval
            </h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              Sellers apply from their dashboard by submitting a seller application. An admin reviews the application
              and approves or declines it. Only approved sellers can create listings in the Transfer Room.
            </p>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-3">
              Approval decides who can list on the marketplace. It is not a guarantee of an account&apos;s condition or
              of how a handover will go, which is why every payment still goes through the escrow flow.
            </p>
            <Link to="/apply-seller" className="inline-flex mt-5 text-sm font-bold hover:underline" style={{ color: '#003BFF' }}>
              Apply to become a seller
            </Link>
          </div>

          <div id="disputes" className="rounded-2xl p-6 md:p-7 border border-konami-mid-gray scroll-mt-20">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#003BFF', color: '#FFFFFF' }}>
              <Scale size={20} />
            </span>
            <h2 className="font-heading text-2xl font-extrabold mt-4" style={{ color: '#001450' }}>
              Disputes and admin contact
            </h2>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-2">
              If the seller does not share the login or the account does not match the listing, the buyer can report a
              problem from the order page during the checking window. The report includes a reason, a note and up to 3
              screenshots.
            </p>
            <p className="text-sm text-konami-text-muted leading-relaxed mt-3">
              The seller can reply with screenshots. An admin reviews the buyer&apos;s report, the seller&apos;s replies,
              the handover stage timestamps, payment records and chat messages. The payment stays held until the admin
              rules for the buyer (refund) or for the seller (release).
            </p>
            <div className="mt-5 flex flex-col sm:flex-row gap-3">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white"
                style={{ background: '#003BFF' }}
              >
                <Mail size={16} /> {SUPPORT_EMAIL}
              </a>
              <a
                href={WHATSAPP_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
                style={{ background: '#FFFFFF', color: '#003BFF', border: '1.5px solid #003BFF' }}
              >
                <MessageCircle size={16} /> WhatsApp {WHATSAPP_NUMBER}
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="px-4 py-12 md:py-16" style={{ background: '#001450' }}>
        <div className="max-w-5xl mx-auto">
          <h2 className="font-heading text-2xl md:text-3xl font-extrabold text-white">Support and links</h2>
          <p className="text-sm text-white/70 mt-2 max-w-2xl">
            Reach the admin team by email or WhatsApp. Follow or review the project on the links below.
          </p>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="rounded-2xl p-4 flex items-center gap-3 transition-colors hover:bg-white/10"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)' }}
            >
              <Mail size={18} style={{ color: '#FFF100' }} />
              <span className="min-w-0">
                <span className="block text-[11px] font-bold uppercase tracking-wide text-white/50">Email support</span>
                <span className="block text-sm font-semibold text-white break-all">{SUPPORT_EMAIL}</span>
              </span>
            </a>
            <a
              href={WHATSAPP_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-2xl p-4 flex items-center gap-3 transition-colors hover:bg-white/10"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)' }}
            >
              <MessageCircle size={18} style={{ color: '#FFF100' }} />
              <span className="min-w-0">
                <span className="block text-[11px] font-bold uppercase tracking-wide text-white/50">WhatsApp support</span>
                <span className="block text-sm font-semibold text-white">{WHATSAPP_NUMBER}</span>
              </span>
            </a>
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            {profileLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-white/80 hover:text-white transition-colors"
                style={{ border: '1px solid rgba(255,255,255,0.25)' }}
              >
                {link.label}
              </a>
            ))}
          </div>

          <p className="mt-8 text-xs text-white/45">
            eHub Market is operated by {OPERATOR_NAME} under {OPERATOR_STUDIO}, {OPERATOR_LOCATION}. Launched {LAUNCH_LABEL}.
          </p>
        </div>
      </section>
    </div>
  );
}
