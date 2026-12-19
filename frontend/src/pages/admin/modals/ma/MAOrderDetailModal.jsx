import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { formatKES } from '../../../../utils/formatters';
import {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  disputeReasonLabel,
  stageTimestampMs,
} from '../../../../utils/handover';
import AdminMessageModal from '../../components/AdminMessageModal';
import DisputeEvidenceColumns from '../../components/DisputeEvidenceColumns';
import HandoverProgressBar from '../../components/HandoverProgressBar';
import {
  CopyButton,
  Icon,
  Modal,
  StatusBadge,
  T,
  WhatsAppButton,
  formatDateTime,
} from '../../components/MAUI';

const partiesOfOrder = (order) =>
  [
    {
      role: 'buyer',
      uid: order.buyerId,
      name: order.buyerName || order.buyerUsername,
      username: order.buyerUsername,
      email: order.buyerEmail,
    },
    {
      role: 'seller',
      uid: order.sellerId,
      name: order.sellerName || order.sellerUsername,
      username: order.sellerUsername,
      email: order.sellerEmail,
    },
  ].filter((party) => party.uid);

function TimelineStep({ label, time, done, actor, doneLabel = '', optional = false, last }) {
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
          {optional && (
            <span
              className="ml-2 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded"
              style={{ background: 'rgba(255,255,255,0.08)', color: T.muted }}
            >
              Optional
            </span>
          )}
        </p>
        <p className="text-[11px] mt-0.5" style={{ color: done ? T.secondary : T.muted }}>
          {done ? `${formatDateTime(time)}${actor ? ` · ${actor}` : ''}` : doneLabel || '—'}
        </p>
      </div>
    </div>
  );
}

function PartyCard({ role, name, phone, email, message, onMessage, canMessage }) {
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

      <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <WhatsAppButton phone={phone} message={message} label="WhatsApp" />
        <button
          type="button"
          onClick={onMessage}
          disabled={!canMessage}
          title={
            canMessage
              ? `Message the ${role.toLowerCase()} as eHub Market Support`
              : `No ${role.toLowerCase()} account linked to this order`
          }
          className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: T.blue }}
        >
          <MessageCircle size={14} />
          Message {role.toLowerCase()}
        </button>
      </div>
    </div>
  );
}

export default function OrderDetailModal({ order, onClose, onRuleBuyer, onRuleSeller }) {
  const [submitting, setSubmitting] = useState('');
  const [messageRole, setMessageRole] = useState('');

  if (!order) return null;

  const status = order.disputed ? 'disputed' : order.status;
  const shortId = order.shortId || String(order.id || '').slice(0, 8).toUpperCase();
  const fee = Number(order.platformFee ?? order.fee ?? 0);
  const amount = Number(order.amount || 0);
  const sellerReceives = Number(order.sellerAmount ?? amount - fee);
  const stageMap = order.handoverStages && typeof order.handoverStages === 'object' ? order.handoverStages : {};

  const steps = [
    { label: 'Order Created', time: order.createdAt, done: Boolean(order.createdAt) },
    ...HANDOVER_STAGES.map((stage) => {
      const entry = stageMap[stage] && typeof stageMap[stage] === 'object' ? stageMap[stage] : {};
      const ms = stageTimestampMs(order, stage);
      const actorName = entry.name || '';
      const roleLabel = entry.role === 'seller' ? 'Seller' : entry.role === 'buyer' ? 'Buyer' : '';
      const actor = actorName && roleLabel ? `${actorName} (${roleLabel})` : actorName || roleLabel;
      return {
        label: entry.label || HANDOVER_STAGE_LABELS[stage] || stage,
        time: ms,
        done: ms != null,
        actor,
        optional: stage === 'buyer_logged_in' || stage === 'buyer_changed_credentials',
      };
    }),
    { label: 'Completed', time: order.completedAt, done: Boolean(order.completedAt) || status === 'completed' },
  ];

  const credentialsText = order.credentials?.email
    ? `Email: ${order.credentials.email}\nPassword: ${order.credentials.password || ''}`
    : '';

  const replies = Array.isArray(order.disputeReplies) ? order.disputeReplies : [];
  const evidence = Array.isArray(order.disputeEvidence) ? order.disputeEvidence : [];
  const reasonText = order.disputeReasonLabel || (order.disputeReason ? disputeReasonLabel(order.disputeReason) : '');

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
          className="rounded-xl px-4 py-3 text-center space-y-1"
          style={{ background: 'rgba(0,59,255,0.12)', border: '1px solid rgba(0,59,255,0.28)' }}
        >
          <p className="text-xs leading-relaxed" style={{ color: 'rgba(255,255,255,0.78)' }}>
            Buyer paid <span className="font-bold text-white">{formatKES(amount)}</span>
            <span style={{ color: T.muted }}> · </span>
            Platform fee <span className="font-bold text-white">{formatKES(fee)}</span>
            <span style={{ color: T.muted }}> · </span>
            Seller receives <span className="font-bold" style={{ color: '#4ADE80' }}>{formatKES(sellerReceives)}</span>
          </p>
          <p className="text-[11px]" style={{ color: T.secondary }}>
            Account link: <span className="font-semibold text-white">{order.accountLinkTypeLabel || accountLinkFallback(order)}</span>
            {order.linkedElsewhere && (
              <>
                {' · '}
                {order.unlinkAcknowledged
                  ? 'Seller promised to unlink before handover'
                  : 'No unlink promise recorded'}
              </>
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <PartyCard
            role="Buyer"
            name={order.buyerName || order.buyerUsername}
            phone={order.buyerPhone || order.buyerWhatsapp}
            email={order.buyerEmail}
            message={`Hello, this is eHub Market support regarding order #${shortId}.`}
            onMessage={() => setMessageRole('buyer')}
            canMessage={Boolean(order.buyerId)}
          />
          <PartyCard
            role="Seller"
            name={order.sellerName || order.sellerUsername}
            phone={order.sellerPhone || order.sellerWhatsapp}
            email={order.sellerEmail}
            message={`Hello, this is eHub Market support regarding order #${shortId}.`}
            onMessage={() => setMessageRole('seller')}
            canMessage={Boolean(order.sellerId)}
          />
        </div>

        <section>
          <h3 className="text-sm font-bold mb-3">Handover Timeline</h3>
          <HandoverProgressBar order={order} theme="dark" className="mb-3" />
          <div className="pl-0.5">
            {steps.map((step, index) => (
              <TimelineStep
                key={step.label}
                label={step.label}
                time={step.time}
                done={step.done}
                actor={step.actor}
                optional={step.optional}
                last={index === steps.length - 1}
              />
            ))}
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-sm font-bold">Login shared on site</h3>
            {credentialsText && <CopyButton value={credentialsText} label="Copy login" />}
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
            {credentialsText || 'No on-site login details. The seller shares the login on WhatsApp.'}
          </div>
        </section>

        {(status === 'disputed' || order.disputeReason || evidence.length > 0 || replies.length > 0) && (
          <section
            className="rounded-xl p-4"
            style={{ background: 'rgba(249,115,22,0.08)', border: '1px solid rgba(249,115,22,0.3)' }}
          >
            <div className="flex items-center gap-2 mb-2">
              <Icon name="alert" size={16} style={{ color: T.orange }} />
              <h3 className="text-sm font-bold" style={{ color: '#FDBA74' }}>Dispute details</h3>
            </div>
            {reasonText && (
              <p className="text-sm font-semibold" style={{ color: 'rgba(255,255,255,0.92)' }}>
                {reasonText}
              </p>
            )}
            {order.disputeDetails && (
              <p className="text-xs mt-1 whitespace-pre-wrap break-words" style={{ color: T.secondary }}>
                {order.disputeDetails}
              </p>
            )}
            {!reasonText && !order.disputeDetails && (
              <p className="text-sm" style={{ color: T.muted }}>No reason provided.</p>
            )}
            {(order.disputedAt || order.disputeRaisedAt) && (
              <p className="text-[11px] mt-1" style={{ color: T.muted }}>
                Reported {formatDateTime(order.disputedAt || order.disputeRaisedAt)}
              </p>
            )}

            <DisputeEvidenceColumns
              evidence={evidence}
              replies={replies}
              theme="dark"
              formatTime={formatDateTime}
              className="mt-3"
            />

            {status === 'disputed' && (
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
            )}
          </section>
        )}
      </div>

      {messageRole && (
        <AdminMessageModal
          theme="dark"
          parties={partiesOfOrder(order)}
          initialRole={messageRole}
          orderId={order.id}
          orderTitle={order.listingTitle || ''}
          onClose={() => setMessageRole('')}
        />
      )}
    </Modal>
  );
}

function accountLinkFallback(order) {
  const type = order.accountLinkType;
  if (!type) return 'Not recorded';
  return String(type).replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
