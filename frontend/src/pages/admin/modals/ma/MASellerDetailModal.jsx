import { formatKES } from '../../../../utils/formatters';

export default function SellerDetailModal({ seller, onClose, onSuspend, onReinstate }) {
  const statusColors = {
    pending: 'text-yellow-400',
    approved: 'text-green-400',
    suspended: 'text-red-400',
  };

  const tierColors = {
    standard: 'text-gray-400',
    silver: 'text-gray-300',
    gold: 'text-amber-400',
    platinum: 'text-purple-400',
    diamond: 'text-cyan-400',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 lg:p-0 bg-black/80" onClick={onClose}>
      <div className="bg-[#001E7A] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto" style={{ border: '1px solid rgba(255,255,255,0.1)' }} onClick={(e) => e.stopPropagation()}>
        <div className="p-4 lg:p-6 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <h2 className="font-heading text-xl font-bold">Seller Details</h2>
          <button onClick={onClose} className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div className="p-4 lg:p-6 space-y-6">
          {/* Header */}
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl flex items-center justify-center text-white font-heading font-bold text-2xl" style={{ background: 'rgba(0,59,255,0.3)' }}>
              {seller.displayName?.[0] || 'S'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-heading text-xl font-bold truncate">{seller.displayName || 'Unknown'}</p>
              <p className="text-white/50 text-sm truncate">{seller.email}</p>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${tierColors[seller.tier] || tierColors.standard} bg-white/10`}>
                  {seller.tier || 'Standard'}
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusColors[seller.status] || statusColors.pending} bg-white/10`}>
                  {seller.status || 'Pending'}
                </span>
                {seller.verified && <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/20 text-amber-400">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="#D4AF37"><path d="M12 2L2 7l10 5 10-5-10-5z"/></svg>
                  Verified
                </span>}
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white/5 rounded-xl p-3 text-center" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-[11px] uppercase tracking-wider">Total Listings</p>
              <p className="font-heading text-xl font-bold">{seller.totalListings || 0}</p>
            </div>
            <div className="bg-white/5 rounded-xl p-3 text-center" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-[11px] uppercase tracking-wider">Active Listings</p>
              <p className="font-heading text-xl font-bold text-green-400">{seller.activeListings || 0}</p>
            </div>
            <div className="bg-white/5 rounded-xl p-3 text-center" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-[11px] uppercase tracking-wider">Total Sales</p>
              <p className="font-heading text-xl font-bold">{formatKES(seller.totalSales || 0)}</p>
            </div>
          </div>

          {/* Additional Info */}
          <div className="space-y-3">
            <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-sm mb-2">M-Pesa Details</p>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p className="text-white/40">Phone</p>
                  <p className="font-medium font-mono">{seller.mpesaPhone || 'Not set'}</p>
                </div>
                <div>
                  <p className="text-white/40">Name</p>
                  <p className="font-medium">{seller.mpesaName || 'Not set'}</p>
                </div>
              </div>
            </div>

            <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-sm mb-2">Ratings</p>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 text-amber-400">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="#D4AF37"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                  <span className="font-bold">{seller.averageRating?.toFixed(1) || '0.0'}</span>
                </div>
                <span className="text-white/50">({seller.totalReviews || 0} reviews)</span>
              </div>
            </div>

            <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-sm mb-2">Joined</p>
              <p>{seller.createdAt ? new Date(seller.createdAt).toLocaleDateString() : 'N/A'}</p>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-4 border-t" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
            {seller.status === 'approved' && (
              <button onClick={() => onSuspend(seller.uid)} className="flex-1 px-4 py-3 rounded-xl font-bold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 transition-colors">
                Suspend Seller
              </button>
            )}
            {seller.status === 'suspended' && (
              <button onClick={() => onReinstate(seller.uid)} className="flex-1 px-4 py-3 rounded-xl font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">
                Reinstate Seller
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}