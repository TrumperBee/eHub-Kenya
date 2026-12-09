import { useState } from 'react';
import { formatKES } from '../../../../utils/formatters';

function PayoutCard({ payout, onMarkPaid, onCopy }) {
  const statusColors = {
    pending: { bg: 'bg-yellow-500/20', text: 'text-yellow-400', dot: 'bg-yellow-500' },
    paid: { bg: 'bg-green-500/20', text: 'text-green-400', dot: 'bg-green-500' },
    failed: { bg: 'bg-red-500/20', text: 'text-red-400', dot: 'bg-red-500' },
  };
  const colors = statusColors[payout.status] || statusColors.pending;

  return (
    <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'rgba(0,59,255,0.2)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><path d="M21 12V7H5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0-4 2 2 0 0 0 0 4"/></svg>
          </div>
          <div>
            <p className="font-semibold">{payout.sellerName || 'Unknown Seller'}</p>
            <p className="text-white/50 text-sm">{payout.sellerEmail || ''}</p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="font-heading text-xl font-bold">{formatKES(payout.amount || 0)}</p>
          <p className="text-white/40 text-[11px]">Platform fee: {formatKES(payout.platformFee || 0)}</p>
        </div>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${colors.dot}`} />
          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${colors.bg} ${colors.text}`}>
            {payout.status}
          </span>
        </div>
        <div className="text-white/40 text-[11px]">
          {payout.requestedAt ? new Date(payout.requestedAt).toLocaleString() : 'N/A'}
        </div>
      </div>

      {payout.mpesaPhone && (
        <div className="mt-3 p-3 rounded-lg bg-white/5" style={{ border: '1px solid rgba(255,255,255,0.05)' }}>
          <p className="text-white/50 text-[11px] mb-1">M-Pesa Details</p>
          <div className="flex items-center gap-2 flex-wrap text-sm">
            <span className="font-mono">{payout.mpesaPhone}</span>
            {payout.mpesaName && <span className="text-white/60">({payout.mpesaName})</span>}
            <button onClick={() => onCopy(payout.mpesaPhone)} className="px-2 py-1 rounded text-[10px] bg-white/10 hover:bg-white/20 text-white/70 transition-colors">Copy</button>
            <button onClick={() => window.open(`https://wa.me/254${payout.mpesaPhone.replace(/^0/, '')}?text=Hello%2C%20regarding%20your%20payout%20of%20${formatKES(payout.amount)}`, '_blank')} className="px-2 py-1 rounded text-[10px] bg-green-500/20 hover:bg-green-500/30 text-green-400 transition-colors">WhatsApp</button>
          </div>
        </div>
      )}

      {payout.status === 'pending' && (
        <button onClick={() => onMarkPaid(payout.id)} className="w-full mt-3 px-4 py-2 rounded-lg text-sm font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">
          Mark as Paid
        </button>
      )}
    </div>
  );
}

function SkeletonPayoutCard() {
  return (
    <div className="bg-white/5 rounded-xl p-4 animate-pulse" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="h-10 w-10 rounded-xl bg-white/10 mb-3" />
      <div className="h-6 w-32 bg-white/10 rounded mb-1" />
      <div className="h-4 w-20 bg-white/10 rounded mb-3" />
      <div className="h-6 w-24 bg-white/10 rounded" />
    </div>
  );
}

export default function PayoutsTab({ data, loading, onRefresh, markPaidOrder, setMarkPaidOrder, onMarkPaid }) {
  const handleCopy = (text) => {
    navigator.clipboard.writeText(text);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-20 bg-white/5 rounded-xl animate-pulse" style={{ border: '1px solid rgba(255,255,255,0.1)' }} />
          ))}
        </div>
        <div className="space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonPayoutCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  const { payouts = [], totalPending = 0, totalFees = 0, count = 0 } = data || {};

  return (
    <div className="space-y-4">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
          <p className="text-white/50 text-sm">Total Pending</p>
          <p className="font-heading text-2xl font-bold mt-1">{formatKES(totalPending)}</p>
        </div>
        <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
          <p className="text-white/50 text-sm">Platform Fees (Pending)</p>
          <p className="font-heading text-2xl font-bold mt-1">{formatKES(totalFees)}</p>
        </div>
        <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
          <p className="text-white/50 text-sm">Payout Requests</p>
          <p className="font-heading text-2xl font-bold mt-1">{count}</p>
        </div>
      </div>

      {/* Payout List */}
      <div className="space-y-3 max-h-[700px] overflow-y-auto">
        {payouts.length === 0 ? (
          <div className="text-center py-12 text-white/40">
            <p className="font-medium mb-1">No payout requests</p>
            <p className="text-sm">Sellers haven't requested payouts yet</p>
          </div>
        ) : (
          payouts.map((payout) => (
            <PayoutCard
              key={payout.id}
              payout={payout}
              onMarkPaid={(id) => setMarkPaidOrder(id)}
              onCopy={handleCopy}
            />
          ))
        )}
      </div>
    </div>
  );
}