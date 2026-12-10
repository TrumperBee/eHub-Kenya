import { useState } from 'react';
import { formatKES } from '../../../../utils/formatters';
import {
  CopyButton,
  Icon,
  Modal,
  StatusBadge,
  T,
  WhatsAppButton,
  formatDateTime,
} from '../../components/MAUI';

function TimelineStep({ label, time, done, last }) {
  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center shrink-0">
        <div
          className="flex items-center justify-center rounded-full"
          style={{
            width: 20,
            height: 20,
            background: done ? T.blue : 'transparent',
            border: `2px solid ${done ? T.blue : 'rgba(255,255,255,0.28)'}`,
            color: '#FFFFFF',
          }}
        >
          {done && <Icon name="check" size={11} strokeWidth={3} />}
        </div>
        {!last && (
          <div
            style={{
              width: 2,
              flex: 1,
              minHeight: 34,
              background: done ? 'rgba(0,59,255,0.55)' : 'rgba(255,255,255,0.12)',
            }}
          />
        )}
      </div>
      <div className="pb-5 min-w-0">
        <p className="text-sm font-semibold" style={{ color: done ? '#FFFFFF' : 'rgba(255,255,255,0.45)' }}>
          {label}
        </p>
        <p className="text-[11px] mt-0.5" style={{ color: done ? T.secondary : T.muted }}>
          {time ? formatDateTime(time) : '—'}
        </p>
      </div>
    </div>
  );
}

function PartyCard({ role, name, phone, email, message }) {
  return (
    <div className="rounded-xl p-4" style={{ background: 'rgba(255,255,255,0.04)', border: `1px solid ${T.border}` }}>
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] mb-2.5" style={{ color: T.muted }}>{role}</p>
      <div className="flex items-center gap-3">
        <div
          className="rounded-full flex items-center justify-center font-bold shrink-0"
          style={{ width: 36, height: 36, background: 'rgba(0,59,255,0.24)', color: '#B9CBFF' }}
        >
          {name?.[0]?.toUpperCase() || role[0]}
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-white truncate">{name || 'Unknown'}</p>
          <p className="text-[11px] truncate" style={{ color: T.muted }}>{email || 'No email on file'}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-3 flex-wrap">
        <span className="font-mono text-sm text-white">{phone || 'No phone'}</span>
        {phone && <CopyButton value={phone} label="Copy" />}
      </div>

      <div className="mt-2.5">
        <WhatsAppButton phone={phone} message={message} label="WhatsApp" />
      </div>
    </div>
  );
}

export default function OrderDetailModal({ order, onClose, onRuleBuyer, onRuleSeller }) {
  const [submitting, setSubmitting] = useState('');

  if (!order) return null;

  const status = order.disputed ? 'disputed' : order.status;
  const paidDone =
    order.paymentStatus === 'paid' ||
    ['awaiting_seller_delivery', 'credentials_submitted', 'disputed', 'completed', 'refunded'].includes(order.status);
  const credentialsDone =
    !!order.credentials?.email ||
    ['credentials_submitted', 'disputed', 'completed', 'refunded'].includes(order.status);
  const verificationDone = !!order.verificationStartedAt;
  const completedDone = !!order.completedAt || order.status === 'completed';
  const shortId = order.shortId || String(order.id || '').slice(0, 8).toUpperCase();
  const fee = Number(order.platformFee ?? order.fee ?? 0);
  const amount = Number(order.amount || 0);
  const sellerReceives = Number(order.sellerAmount ?? amount - fee);

  const credentialsText = order.credentials?.email
    ? `Email: ${order.credentials.email}\nPassword: ${order.credentials.password || ''}`
    : '';

  const steps = [
    { label: 'Order Created', time: order.createdAt, done: true },
    { label: 'Payment Confirmed', time: order.paidAt || (paidDone ? order.updatedAt : null), done: paidDone },
    {
      label: 'Credentials Submitted',
      time: order.credentialsSubmittedAt || (credentialsDone ? order.updatedAt : null),
      done: credentialsDone,
    },
    { label: 'Verification Started', time: order.verificationStartedAt, done: verificationDone },
    { label: 'Completed', time: order.completedAt, done: completedDone },
  ];

  const handleRule = async (kind) => {
    setSubmitting(kind);
    try {
      if (kind === 'buyer') await onRuleBuyer(order.id);
      else await onRuleSeller(order.id);
    } finally {
      setSubmitting('');
    }
  };

  return (
    <Modal
      title="Order Details"
      subtitle={`#${shortId}${order.listingTitle ? ` · ${order.listingTitle}` : ''}`}
      onClose={onClose}
      maxWidth="md:max-w-2xl"
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <StatusBadge status={status} />
            <CopyButton value={shortId} label="Copy ID" />
          </div>
          <p className="text-[11px]" style={{ color: T.muted }}>
            Created {formatDateTime(order.createdAt)}
          </p>
        </div>

        <div
          className="rounded-xl px-4 py-3 text-center"
          style={{ background: 'rgba(0,59,255,0.12)', border: '1px solid rgba(0,59,255,0.28)' }}
        >
          <p className="text-xs leading-relaxed" style={{ color: 'rgba(255,255,255,0.78)' }}>
            Buyer paid <span className="font-bold text-white">{formatKES(amount)}</span>
            <span style={{ color: T.muted }}> · </span>
            Platform fee <span className="font-bold text-white">{formatKES(fee)}</span>
            <span style={{ color: T.muted }}> · </span>
            Seller receives <span className="font-bold" style={{ color: '#4ADE80' }}>{formatKES(sellerReceives)}</span>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <PartyCard
            role="Buyer"
            name={order.buyerName || order.buyerUsername}
            phone={order.buyerPhone}
            email={order.buyerEmail}
            message={`Hello, this is eHub Market support regarding order #${shortId}.`}
          />
          <PartyCard
            role="Seller"
            name={order.sellerName || order.sellerUsername}
            phone={order.sellerPhone}
            email={order.sellerEmail}
            message={`Hello, this is eHub Market support regarding order #${shortId}.`}
          />
        </div>

        <section>
          <h3 className="text-sm font-bold mb-3">Timeline</h3>
          <div className="pl-0.5">
            {steps.map((step, index) => (
              <TimelineStep
                key={step.label}
                label={step.label}
                time={step.time}
                done={step.done}
                last={index === steps.length - 1}
              />
            ))}
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-sm font-bold">Credentials submitted</h3>
            {credentialsText && <CopyButton value={credentialsText} label="Copy all" />}
          </div>
          <div
            className="rounded-lg p-3 font-mono text-xs whitespace-pre-wrap break-all"
            style={{
              background: 'rgba(0,8,35,0.55)',
              border: `1px solid ${T.border}`,
              color: credentialsText ? 'rgba(255,255,255,0.88)' : T.muted,
              lineHeight: 1.6,
            }}
          >
            {credentialsText || 'No credentials submitted yet.'}
          </div>
        </section>

        {(status === 'disputed' || status === 'awaiting_admin') && (
          <section
            className="rounded-xl p-4"
            style={{ background: 'rgba(249,115,22,0.08)', border: '1px solid rgba(249,115,22,0.3)' }}
          >
            <div className="flex items-center gap-2 mb-2">
              <Icon name="alert" size={16} style={{ color: T.orange }} />
              <h3 className="text-sm font-bold" style={{ color: '#FDBA74' }}>Dispute details</h3>
            </div>
            <p className="text-sm" style={{ color: 'rgba(255,255,255,0.8)' }}>
              {order.disputeReason || order.disputeDetails || 'No reason provided.'}
            </p>
            {order.disputeDetails && order.disputeReason && order.disputeDetails !== order.disputeReason && (
              <p className="text-xs mt-1" style={{ color: T.secondary }}>{order.disputeDetails}</p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-4">
              <button
                type="button"
                onClick={() => handleRule('buyer')}
                disabled={!!submitting}
                className="rounded-lg px-4 py-3 text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ background: 'transparent', border: '1.5px solid #F87171', color: '#F87171' }}
              >
                {submitting === 'buyer' ? 'Ruling…' : 'Rule for Buyer'}
              </button>
              <button
                type="button"
                onClick={() => handleRule('seller')}
                disabled={!!submitting}
                className="rounded-lg px-4 py-3 text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ background: 'transparent', border: '1.5px solid #4ADE80', color: '#4ADE80' }}
              >
                {submitting === 'seller' ? 'Ruling…' : 'Rule for Seller'}
              </button>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
