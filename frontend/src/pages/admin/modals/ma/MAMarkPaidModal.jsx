import { useState } from 'react';
import { formatKES } from '../../../../utils/formatters';

export default function MarkPaidModal({ payout, onClose, onConfirm }) {
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onConfirm(payout.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80" onClick={onClose}>
      <div className="bg-[#001E7A] rounded-2xl max-w-md w-full" style={{ border: '1px solid rgba(255,255,255,0.1)' }} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={handleSubmit}>
          <div className="p-4 lg:p-6 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
            <h2 className="font-heading text-xl font-bold">Mark Payout as Paid</h2>
            <button type="button" onClick={onClose} className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          <div className="p-4 lg:p-6 space-y-4">
            <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: 'rgba(0,59,255,0.2)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><path d="M21 12V7H5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0-4 2 2 0 0 0 0 4"/></svg>
                  </div>
                  <div>
                    <p className="font-semibold">{payout?.sellerName || 'Unknown Seller'}</p>
                    <p className="text-white/50 text-sm">{payout?.sellerEmail || ''}</p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-yellow-500/20 text-yellow-400">Pending</span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div>
                  <p className="text-white/50 text-[11px]">Amount</p>
                  <p className="font-heading text-lg font-bold">{formatKES(payout?.amount || 0)}</p>
                </div>
                <div className="border-l" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                  <p className="text-white/50 text-[11px]">Platform Fee</p>
                  <p className="font-heading text-lg font-bold">{formatKES(payout?.platformFee || 0)}</p>
                </div>
                <div className="border-l" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                  <p className="text-white/50 text-[11px]">Net to Seller</p>
                  <p className="font-heading text-lg font-bold text-green-400">{formatKES((payout?.amount || 0) - (payout?.platformFee || 0))}</p>
                </div>
              </div>
              {payout?.mpesaPhone && (
                <div className="mt-3 p-3 rounded-lg bg-green-500/10" style={{ border: '1px solid rgba(34,197,94,0.3)' }}>
                  <p className="text-green-400 text-[11px] mb-1">M-Pesa Details</p>
                  <p className="font-mono text-sm">{payout.mpesaPhone}</p>
                  {payout.mpesaName && <p className="text-white/60 text-sm">({payout.mpesaName})</p>}
                </div>
              )}
            </div>

            <p className="text-white/70 text-sm">Confirm you have sent the M-Pesa payment to the seller. This will update the payout status to "Paid" and notify the seller.</p>

            <div className="flex gap-3 pt-2">
              <button type="button" onClick={onClose} className="flex-1 px-4 py-3 rounded-xl font-bold bg-white/10 text-white hover:bg-white/20 transition-colors">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="flex-1 px-4 py-3 rounded-xl font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors disabled:opacity-50">
                {submitting ? 'Marking Paid...' : 'Mark as Paid'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}