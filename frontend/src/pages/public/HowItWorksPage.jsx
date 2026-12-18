import { Search, ShoppingBag, CreditCard, MessageSquare, CheckCircle } from 'lucide-react';

const steps = [
  { icon: Search, title: 'Browse Accounts', desc: 'Find the account that matches your budget and squad goals. Filter by tier, price, and more on the Browse page.' },
  { icon: ShoppingBag, title: 'Click Buy Now', desc: 'Select your perfect account and click Buy Now. Your order is created instantly.' },
  { icon: CreditCard, title: 'Pay Securely', desc: 'Checkout is handled securely by ZetuPay via M-Pesa STK Push. Approve the prompt on your phone. Your payment is held in escrow until you confirm the account.' },
  { icon: MessageSquare, title: 'Handover on WhatsApp', desc: 'Once payment is confirmed, chat with the seller on WhatsApp from your order page. The seller shares the login and reads out any Konami code sent to their email.' },
  { icon: CheckCircle, title: 'Check & Confirm', desc: 'Log in, change the email and password, then tell the seller. They tap "Handover done" and you have 30 minutes to tap "Confirm, all good" or report a problem.' },
];

const faqs = [
  { q: 'Is my money safe?', a: 'Yes. Every payment is held in escrow until you tap "Confirm, all good" or the 30-minute check window ends without a problem report. The seller is only paid after that.' },
  { q: 'What if the seller doesn\'t deliver?', a: 'If the seller does not share the login within 5 hours, you can report a problem from your order page. Add a note and up to 3 screenshots, and our team will investigate. While a dispute is open, the seller cannot be paid.' },
  { q: 'How long does transfer take?', a: 'Most sellers share the login within a few hours of payment. Once the seller taps "Handover done", you have 30 minutes to confirm or report a problem.' },
  { q: 'What payment methods are accepted?', a: 'M-Pesa STK Push powers all payments securely. At checkout you enter your M-Pesa number and approve the prompt on your phone. Your payment is held in escrow until you confirm the account.' },
];

export default function HowItWorksPage() {
  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-16 pb-20 md:pb-0 min-h-screen bg-konami-light-gray animate-fade-in">
      <section className="py-10 md:py-16">
        <div className="max-w-4xl mx-auto px-4 text-center">
          <h1 className="font-heading text-4xl font-extrabold text-konami-text mb-4">How It Works</h1>
          <p className="text-konami-text-muted max-w-2xl mx-auto">
            Buying an eFootball account on our platform is simple, secure, and fast.
            Follow these 5 steps to get your dream squad.
          </p>
        </div>
      </section>

      <section className="pb-16">
        <div className="max-w-3xl mx-auto px-4">
          <div className="space-y-8">
            {steps.map((step, i) => (
              <div key={i} className="flex gap-5">
                <div className="flex flex-col items-center">
                  <div className="w-12 h-12 rounded-full bg-konami-blue flex items-center justify-center shrink-0">
                    <step.icon size={20} className="text-white" />
                  </div>
                  {i < steps.length - 1 && (
                    <div className="w-0.5 flex-1 bg-konami-mid-gray mt-2" />
                  )}
                </div>
                <div className="pb-8">
                  <h3 className="font-heading text-xl font-bold text-konami-text mb-2">
                    Step {i + 1}: {step.title}
                  </h3>
                  <p className="text-sm text-konami-text-muted leading-relaxed">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-12 bg-white border-t border-konami-mid-gray">
        <div className="max-w-3xl mx-auto px-4">
          <h2 className="font-heading text-3xl font-extrabold text-konami-text text-center mb-8">Frequently Asked Questions</h2>
          <div className="space-y-4">
            {faqs.map((faq, i) => (
              <div key={i} className="card p-5">
                <h3 className="font-heading text-lg font-bold text-konami-text mb-2">{faq.q}</h3>
                <p className="text-sm text-konami-text-muted leading-relaxed">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
