import { useState } from 'react';

export default function SuspendSellerModal({ seller, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setSubmitting(true);
    try {
      await onConfirm(seller.uid, reason);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80" onClick={onClose}>
      <div className="bg-[#001E7A] rounded-2xl max-w-md w-full" style={{ border: '1px solid rgba(255,255,255,0.1)' }} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={handleSubmit}>
          <div className="p-4 lg:p-6 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
            <h2 className="font-heading text-xl font-bold">Suspend Seller</h2>
            <button type="button" onClick={onClose} className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          <div className="p-4 lg:p-6 space-y-4">
            <div className="bg-orange-500/10 rounded-xl p-4" style={{ border: '1px solid rgba(249,115,22,0.3)' }}>
              <p className="text-orange-400 font-medium mb-1">⚠ Suspending a Seller</p>
              <p className="text-white/70 text-sm">This will deactivate all their listings and prevent new sales. The seller will be notified with the reason you provide.</p>
            </div>

            <p className="text-white/70">Suspending <strong>{seller?.displayName || 'Unknown'}</strong> ({seller?.email}). Please provide a reason.</p>

            <div>
              <label className="block text-sm font-medium text-white/70 mb-2">Reason for suspension</label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={4}
                placeholder="e.g., Multiple disputes, policy violation, fraudulent activity, poor seller performance..."
                className="w-full px-4 py-3 rounded-xl text-white placeholder-white/40 bg-white/5 resize-none" style={{ border: '1px solid rgba(255,255,255,0.1)' }}
                required
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button type="button" onClick={onClose} className="flex-1 px-4 py-3 rounded-xl font-bold bg-white/10 text-white hover:bg-white/20 transition-colors">
                Cancel
              </button>
              <button type="submit" disabled={submitting || !reason.trim()} className="flex-1 px-4 py-3 rounded-xl font-bold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 transition-colors disabled:opacity-50">
                {submitting ? 'Suspending...' : 'Suspend Seller'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}