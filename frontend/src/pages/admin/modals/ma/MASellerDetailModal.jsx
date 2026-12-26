import { formatKES } from '../../../../utils/formatters';
import { getTierFromSalesCount } from '../../../../utils/sellerTier';
import {
  CopyButton,
  Icon,
  Modal,
  StatusBadge,
  T,
  TierBadge,
  WhatsAppButton,
  formatDate,
} from '../../components/MAUI';

function Stat({ label, value, color }) {
  return (
    <div className="rounded-lg px-3 py-2.5 text-center" style={{ background: 'rgba(255,255,255,0.04)', border: `1px solid ${T.borderSoft}` }}>
      <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: T.muted }}>{label}</p>
      <p className="font-bold mt-1 truncate" style={{ color: color || '#FFFFFF' }}>{value}</p>
    </div>
  );
}

export default function SellerDetailModal({ seller, onClose, onSuspend, onReinstate }) {
  if (!seller) return null;

  const status = seller.sellerStatus || seller.status || 'pending';
  const name = seller.displayName || seller.username || 'Unknown seller';
  const phone = seller.phoneNumber || seller.phone || '';
  const tier = seller.tier || seller.sellerTier || getTierFromSalesCount(seller.completedSalesCount).label;

  return (
    <Modal title="Seller details" subtitle={seller.email || undefined} onClose={onClose} maxWidth="md:max-w-lg">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <div
            className="rounded-full flex items-center justify-center font-bold shrink-0"
            style={{ width: 48, height: 48, background: 'rgba(0,59,255,0.24)', color: '#B9CBFF', fontSize: 18 }}
          >
            {name[0]?.toUpperCase() || 'S'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold text-white truncate">{name}</p>
            <p className="text-xs truncate" style={{ color: T.muted }}>
              @{seller.username || name} · Joined {formatDate(seller.createdAt)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <TierBadge tier={tier} />
            <StatusBadge status={status} />
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: 'rgba(255,255,255,0.04)', border: `1px solid ${T.border}` }}>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>Phone</p>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="font-mono font-bold text-white" style={{ fontSize: '1.25rem' }}>{phone || 'Not provided'}</span>
            {phone && <CopyButton value={phone} label="Copy" />}
          </div>
          <div className="mt-3">
            <WhatsAppButton
              phone={phone}
              message={`Hello ${name}, this is eHub Market support regarding your seller account.`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <Stat label="Completed sales" value={Number(seller.completedSalesCount || 0)} />
          <Stat label="Active listings" value={Number(seller.activeListingsCount || 0)} color="#4ADE80" />
          <Stat label="Revenue" value={formatKES(seller.totalRevenue || 0)} />
          <Stat label="Rating" value={`${Number(seller.avgRating || seller.sellerRating || 0).toFixed(1)} / 5`} color="#FACC15" />
          <Stat
            label="Warnings"
            value={`${Math.min(3, Math.max(0, Number(seller.warnings || 0)))} of 3`}
            color={Number(seller.warnings || 0) >= 2 ? '#F87171' : Number(seller.warnings || 0) > 0 ? '#FB923C' : '#FFFFFF'}
          />
          <Stat label="M-Pesa" value={seller.mpesaName || 'Not set'} />
        </div>

        {seller.suspensionReason && (
          <div className="rounded-lg px-3 py-2.5" style={{ background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.28)' }}>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: '#FCA5A5' }}>Suspension reason</p>
            <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.8)' }}>{seller.suspensionReason}</p>
          </div>
        )}

        {status === 'approved' && (
          <button
            type="button"
            onClick={() => onSuspend(seller.uid)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-bold"
            style={{ background: 'transparent', border: `1.5px solid ${T.orange}`, color: T.orange }}
          >
            <Icon name="alert" size={16} />
            Suspend seller
          </button>
        )}

        {status === 'suspended' && (
          <button
            type="button"
            onClick={() => onReinstate(seller.uid)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-bold"
            style={{ background: 'transparent', border: '1.5px solid #4ADE80', color: '#4ADE80' }}
          >
            <Icon name="check" size={16} />
            Reinstate seller
          </button>
        )}
      </div>
    </Modal>
  );
}
