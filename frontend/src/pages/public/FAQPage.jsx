import { useState } from 'react';
import { LifeBuoy, MessageCircle } from 'lucide-react';
import FeedbackModal from '../../components/common/FeedbackModal';
import Seo from '../../components/common/Seo';
import { FAQ_CATEGORIES } from '../../data/faq';
import { SUPPORT_EMAIL, WHATSAPP_LINK, buildFaqPageJsonLd } from '../../utils/site';

const FAQ_JSON_LD = buildFaqPageJsonLd(FAQ_CATEGORIES);
const PAGE_TITLE = 'eFootball Account FAQ | Escrow, Sellers and Fees | eHub Market';
const PAGE_DESCRIPTION =
  'Answers about buying eFootball accounts in Kenya, how M-Pesa escrow works, seller approval, platform fees and what to do if an account does not work.';

export default function FAQPage() {
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-konami-light-gray animate-fade-in">
      <Seo
        title={PAGE_TITLE}
        description={PAGE_DESCRIPTION}
        path="/faq"
        jsonLd={FAQ_JSON_LD}
      />

      <section className="py-10 md:py-16">
        <div className="max-w-4xl mx-auto px-4">
          <div className="text-center mb-10">
            <p
              className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-heading font-bold uppercase tracking-[0.18em] mb-4"
              style={{ background: '#FFFFFF', color: '#003BFF', border: '1px solid rgba(0,59,255,0.2)' }}
            >
              <LifeBuoy size={14} /> Frequently Asked Questions
            </p>
            <h1 className="font-heading text-3xl sm:text-4xl font-extrabold mb-4" style={{ color: '#001450' }}>
              eFootball Account FAQ
            </h1>
            <p className="text-konami-text-muted max-w-2xl mx-auto">
              Buying, selling, M-Pesa escrow, seller approval and platform fees explained for eHub Market in Kenya.
            </p>
          </div>

          <div className="space-y-8">
            {FAQ_CATEGORIES.map((category) => (
              <section key={category.title} aria-labelledby={`faq-${category.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}>
                <h2
                  id={`faq-${category.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
                  className="font-heading text-sm font-extrabold uppercase tracking-[0.16em] mb-3"
                  style={{ color: '#003BFF' }}
                >
                  {category.title}
                </h2>
                <div className="space-y-3">
                  {category.questions.map((faq) => (
                    <article
                      key={faq.q}
                      className="rounded-2xl bg-white p-5 border border-konami-mid-gray"
                    >
                      <h3 className="font-heading text-base md:text-lg font-bold mb-2" style={{ color: '#001450' }}>
                        {faq.q}
                      </h3>
                      <p className="text-sm text-konami-text-muted leading-relaxed">{faq.a}</p>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <div
            className="mt-10 rounded-2xl p-6 sm:p-8 text-center"
            style={{ background: '#001450', borderTop: '4px solid #FFF100' }}
          >
            <h2 className="font-heading text-xl font-extrabold text-white mb-2">
              Still need help?
            </h2>
            <p className="text-sm text-white/70 mb-5 max-w-lg mx-auto">
              Reach the admin team at{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="underline" style={{ color: '#FFF100' }}>
                {SUPPORT_EMAIL}
              </a>{' '}
              or on WhatsApp at{' '}
              <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: '#FFF100' }}>
                +254 713 079 528
              </a>
              . You can also send feedback below.
            </p>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="inline-flex items-center gap-2 rounded-full px-6 py-3 font-heading text-sm font-bold uppercase tracking-wide transition-colors"
              style={{ background: '#FFF100', color: '#111111' }}
            >
              <MessageCircle size={16} /> Send Feedback
            </button>
          </div>
        </div>
      </section>

      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
    </div>
  );
}
