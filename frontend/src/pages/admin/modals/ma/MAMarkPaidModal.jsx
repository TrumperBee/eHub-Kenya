import { useState } from 'react';
import { formatKES } from '../../../../utils/formatters';
import { Icon, Modal, T } from '../../components/MAUI';

function payoutNet(payout) {
  const net = Number(payout?.payoutAmount);
  if (Number.isFinite(net) && net > 0) return net;
  return Math.max(0, Number(payout?.amount || 0) - Number(payout?.platformFee || payout?.fee || 0));
}

export default function MarkPaidModal({ payout, onClose, onConfirm }) {
  const [submitting, setSubmitting] = useState(false);

  if (!payout) return null;

  const net = payoutNet(payout);
  const phone = payout.mpesaPhone || payout.sellerPhone || 'the seller';

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm(payout.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="Confirm payout" onClose={onClose} maxWidth="md:max-w-md">
      <div className="space-y-4">
        <div
          className="rounded-xl p-4 text-center"
          style={{ background: 'rgba(0,59,255,0.12)', border: '1px solid rgba(0,59,255,0.28)' }}
        >
          <div
            className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
            style={{ background: 'rgba(0,59,255,0.2)', color: '#8FB0FF' }}
          >
            <Icon name="wallet" size={22} />
          </div>
          <p className="text-sm font-semibold text-white">{payout.sellerName || 'Seller'}</p>
          <p className="font-bold mt-1" style={{ fontSize: '1.6rem', color: '#4ADE80' }}>{formatKES(net)}</p>
          <p className="font-mono text-sm mt-1" style={{ color: T.secondary }}>{phone}</p>
        </div>

        <p className="text-sm text-center leading-relaxed" style={{ color: 'rgba(255,255,255,0.75)' }}>
          You are about to confirm payment of <span className="font-bold text-white">{formatKES(net)}</span> to{' '}
          <span className="font-semibold text-white">{phone}</span>. This cannot be undone.
        </p>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg px-4 py-3 text-sm font-bold disabled:opacity-50"
            style={{ background: 'rgba(255,255,255,0.07)', border: `1px solid ${T.border}`, color: '#FFFFFF' }}
          >
            CANCEL
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="rounded-lg px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
            style={{ background: T.blue }}
          >
            {submitting ? 'Confirming…' : 'CONFIRM'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
