import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { formatKES } from '../../../../utils/formatters';
import AdminMessageModal from '../../components/AdminMessageModal';
import {
  CopyButton,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  T,
  WhatsAppButton,
  formatDate,
} from '../../components/MAUI';

function payoutFee(payout, feePercent = 0) {
  const recorded = Number(payout.platformFee ?? payout.fee);
  if (recorded !== undefined && Number.isFinite(recorded) && (payout.platformFee !== undefined || payout.fee !== undefined)) {
    return recorded;
  }
  const amount = Number(payout.amount) || 0;
  return Math.round(amount * (Math.max(0, Number(feePercent) || 0) / 100));
}

function payoutNet(payout, feePercent = 0) {
  const net = Number(payout.payoutAmount);
  if (Number.isFinite(net) && net > 0) return net;
  return Math.max(0, Number(payout.amount || 0) - payoutFee(payout, feePercent));
}

function PayoutCard({ payout, feePercent, onMarkPaid, onMessage }) {
  const phone = payout.mpesaPhone || payout.sellerPhone || '';
  const net = payoutNet(payout, feePercent);
  const fee = payoutFee(payout, feePercent);

  return (
    <article
      className="ma-fade"
      style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-white truncate" style={{ fontSize: '1.05rem' }}>
            {payout.sellerName || payout.sellerDisplayName || 'Unknown seller'}
          </p>
          <p className="text-xs truncate mt-0.5" style={{ color: T.muted }}>
            {payout.sellerEmail || 'No email on file'}
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide shrink-0"
          style={{ color: '#FACC15', background: 'rgba(250,204,21,0.12)', border: '1px solid rgba(250,204,21,0.3)' }}
        >
          {payout.status || 'pending'}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>M-Pesa number</p>
        <div className="flex items-center gap-2 mt-1 flex-wrap">
          <p className="font-bold font-mono text-white" style={{ fontSize: '1.5rem', lineHeight: 1.15 }}>
            {phone || 'Not provided'}
          </p>
          {phone && <CopyButton value={phone} label="Copy" />}
        </div>
        {payout.mpesaName && (
          <p className="text-xs mt-1" style={{ color: T.secondary }}>{payout.mpesaName}</p>
        )}
      </div>

      <div className="flex items-end justify-between gap-3 mt-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>Pay</p>
          <p className="font-bold" style={{ fontSize: '1.35rem', color: '#4ADE80' }}>{formatKES(net)}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px]" style={{ color: T.muted }}>
            Platform fee{feePercent > 0 ? ` (${feePercent}%)` : ''}
          </p>
          <p className="text-sm font-semibold" style={{ color: T.secondary }}>
            {formatKES(fee)}
          </p>
        </div>
      </div>

      <p className="text-[11px] mt-2" style={{ color: T.muted }}>
        Completed {formatDate(payout.completedAt || payout.requestedAt)}
        {payout.shortId ? ` · Order #${payout.shortId}` : ''}
      </p>

      <div className="mt-4 space-y-2">
        <WhatsAppButton
          phone={phone}
          message={`Hello ${payout.sellerName || 'there'}, this is eHub Market. We are processing your payout of ${formatKES(net)}.`}
        />
        <button
          type="button"
          onClick={() => onMessage(payout)}
          disabled={!payout.sellerId && !payout.buyerId}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: 'rgba(255,255,255,0.06)', border: `1px solid ${T.border}`, color: '#FFFFFF' }}
        >
          <MessageCircle size={16} />
          Message
        </button>
        <button
          type="button"
          onClick={() => onMarkPaid(payout.id)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90"
          style={{ background: T.blue }}
        >
          <Icon name="check" size={16} />
          Mark as Paid
        </button>
      </div>
    </article>
  );
}

function PayoutSkeleton() {
  return (
    <div style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}>
      <div className="flex items-start justify-between">
        <div className="space-y-2">
          <Skeleton style={{ width: 150, height: 13 }} />
          <Skeleton style={{ width: 190, height: 9 }} />
        </div>
        <Skeleton style={{ width: 64, height: 20, borderRadius: 99 }} />
      </div>
      <Skeleton className="mt-4" style={{ width: 110, height: 8 }} />
      <Skeleton className="mt-2" style={{ width: 190, height: 26 }} />
      <div className="flex items-end justify-between mt-4">
        <Skeleton style={{ width: 110, height: 24 }} />
        <Skeleton style={{ width: 70, height: 14 }} />
      </div>
      <Skeleton className="mt-4" style={{ height: 38, borderRadius: 8 }} />
      <Skeleton className="mt-2" style={{ height: 38, borderRadius: 8 }} />
    </div>
  );
}

export default function PayoutsTab({ data, loading, error, onRefresh, setMarkPaidOrder }) {
  const [messageTarget, setMessageTarget] = useState(null);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton style={{ height: 76, borderRadius: 12 }} />
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <PayoutSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  const { payouts = [], totalPending = 0, count = 0 } = data || {};
  const feePercent = Math.max(0, Number(data?.platformFeePercent) || 0);

  return (
    <div className="space-y-4">
      <div
        className="w-full ma-fade"
        style={{ background: T.blue, borderRadius: 12, padding: '16px 18px' }}
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <p className="text-sm font-semibold text-white/90">
            <span className="font-bold text-white">{count}</span> {count === 1 ? 'payout' : 'payouts'} pending
          </p>
          <p className="text-sm font-semibold text-white/90">
            Total due: <span className="font-bold text-white" style={{ fontSize: '1.1rem' }}>{formatKES(totalPending)}</span>
          </p>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={onRefresh} />}

      <div className="space-y-3">
        {payouts.length === 0 ? (
          <EmptyState
            icon="wallet"
            title="No payouts pending"
            description="Completed orders waiting for seller payment will appear here."
            actionLabel="Refresh"
            onAction={onRefresh}
          />
        ) : (
          payouts.map((payout) => (
            <PayoutCard
              key={payout.id}
              payout={payout}
              feePercent={feePercent}
              onMarkPaid={setMarkPaidOrder}
              onMessage={setMessageTarget}
            />
          ))
        )}
      </div>

      {messageTarget && (
        <AdminMessageModal
          theme="dark"
          parties={[
            {
              role: 'seller',
              uid: messageTarget.sellerId,
              name: messageTarget.sellerName || messageTarget.sellerDisplayName,
              username: messageTarget.sellerUsername,
              email: messageTarget.sellerEmail,
            },
            {
              role: 'buyer',
              uid: messageTarget.buyerId,
              name: messageTarget.buyerName || messageTarget.buyerDisplayName,
              username: messageTarget.buyerUsername,
            },
          ]}
          initialRole="seller"
          orderId={messageTarget.orderId || messageTarget.id}
          orderTitle={messageTarget.listingTitle || ''}
          onClose={() => setMessageTarget(null)}
        />
      )}
    </div>
  );
}
