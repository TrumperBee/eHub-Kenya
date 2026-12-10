import { useState } from 'react';
import { Modal, T } from '../../components/MAUI';

export default function DeclineSellerModal({ seller, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!seller) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!reason.trim()) {
      setError('Please give the seller a reason for the decline.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onConfirm(seller.uid, reason.trim());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Decline seller application"
      subtitle={seller.displayName || seller.username || seller.email}
      onClose={onClose}
      maxWidth="md:max-w-md"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg px-4 py-3 text-sm font-bold disabled:opacity-50"
            style={{ background: 'rgba(255,255,255,0.07)', border: `1px solid ${T.border}`, color: '#FFFFFF' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="decline-seller-form"
            disabled={submitting}
            className="rounded-lg px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
            style={{ background: T.red }}
          >
            {submitting ? 'Declining…' : 'Decline'}
          </button>
        </div>
      }
    >
      <form id="decline-seller-form" onSubmit={handleSubmit} className="space-y-3">
        <p className="text-sm" style={{ color: T.secondary }}>
          Tell the seller why their application was not approved. The reason is saved with the application.
        </p>
        <label className="block text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: T.muted }}>
          Reason
        </label>
        <textarea
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (error) setError('');
          }}
          rows={4}
          maxLength={400}
          placeholder="For example: incomplete account details or no verifiable sales history."
          className="w-full rounded-lg px-3 py-2.5 text-sm text-white placeholder-white/30 outline-none"
          style={{ background: 'rgba(0,8,35,0.45)', border: `1px solid ${error ? T.red : T.border}`, resize: 'vertical' }}
        />
        <div className="flex items-center justify-between gap-2">
          {error ? <p className="text-xs" style={{ color: '#FCA5A5' }}>{error}</p> : <span />}
          <p className="text-[11px]" style={{ color: T.muted }}>{reason.length}/400</p>
        </div>
      </form>
    </Modal>
  );
}
