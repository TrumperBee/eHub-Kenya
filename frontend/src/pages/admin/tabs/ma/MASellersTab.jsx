import { useState, useEffect } from 'react';
import { formatKES } from '../../../../utils/formatters';

function SellerCard({ seller, onApprove, onDecline, onSuspend, onReinstate, onView, tierStyles, statusStyles }) {
  return (
    <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 text-white font-heading font-bold text-lg" style={{ background: 'rgba(0,59,255,0.3)' }}>
          {seller.displayName?.[0] || 'S'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold truncate">{seller.displayName || 'Unknown'}</p>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${tierStyles[seller.tier] || tierStyles.standard}`}>
              {seller.tier || 'Standard'}
            </span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusStyles[seller.status] || statusStyles.pending}`}>
              {seller.status || 'Pending'}
            </span>
            {seller.verified && <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/20 text-amber-400">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="#D4AF37"><path d="M12 2L2 7l10 5 10-5-10-5z"/></svg>
              Verified
            </span>}
          </div>
          <p className="text-white/50 text-sm mt-1 truncate">{seller.email}</p>
          <p className="text-white/40 text-[11px] mt-0.5">Applied {seller.createdAt ? new Date(seller.createdAt).toLocaleDateString() : 'N/A'}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {seller.status === 'pending' && (
            <>
              <button onClick={() => onApprove(seller.uid)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">Approve</button>
              <button onClick={() => onDecline(seller)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors">Decline</button>
            </>
          )}
          {seller.status === 'approved' && (
            <>
              <button onClick={() => onSuspend(seller.uid)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 transition-colors">Suspend</button>
              <button onClick={() => onView(seller)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white/10 text-white hover:bg-white/20 transition-colors">View</button>
            </>
          )}
          {seller.status === 'suspended' && (
            <button onClick={() => onReinstate(seller.uid)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">Reinstate</button>
          )}
        </div>
      </div>
    </div>
  );
}

function SkeletonSellerCard() {
  return (
    <div className="bg-white/5 rounded-xl p-4 animate-pulse" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-xl bg-white/10 shrink-0" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-40 bg-white/10 rounded" />
          <div className="h-3 w-48 bg-white/10 rounded" />
          <div className="h-3 w-32 bg-white/10 rounded" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-20 bg-white/10 rounded-lg" />
          <div className="h-8 w-20 bg-white/10 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

const tierStyles = {
  standard: 'bg-gray-500/20 text-gray-400',
  silver: 'bg-gray-300/20 text-gray-300',
  gold: 'bg-amber-500/20 text-amber-400',
  platinum: 'bg-purple-500/20 text-purple-400',
  diamond: 'bg-cyan-500/20 text-cyan-400',
};

const statusStyles = {
  pending: 'bg-yellow-500/20 text-yellow-400',
  approved: 'bg-green-500/20 text-green-400',
  suspended: 'bg-red-500/20 text-red-400',
};

export default function SellersTab({ 
  data, 
  loading, 
  onRefresh, 
  onApprove, 
  onDecline, 
  onSuspend, 
  onReinstate,
  setDeclineSeller,
  setSuspendSellerId,
  declineSeller,
  suspendSellerId,
  selectedSeller,
  setSelectedSeller,
}) {
  const [activeSubTab, setActiveSubTab] = useState('pending');
  const [searchQuery, setSearchQuery] = useState('');

  const handleRefresh = () => onRefresh(searchQuery);

  const subTabs = [
    { id: 'pending', label: 'Pending', count: data?.pending?.length || 0 },
    { id: 'approved', label: 'Approved', count: data?.approved?.length || 0 },
    { id: 'suspended', label: 'Suspended', count: data?.suspended?.length || 0 },
  ];

  const currentSellers = data?.[activeSubTab] || [];

  const filteredSellers = currentSellers.filter(s => 
    (s.displayName?.toLowerCase().includes(searchQuery.toLowerCase()) || 
     s.email?.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex gap-1">
            {subTabs.map(t => (
              <div key={t.id} className="h-10 w-24 bg-white/5 rounded-lg" />
            ))}
          </div>
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonSellerCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="flex gap-1 bg-white/5 rounded-lg p-1" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
        {subTabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveSubTab(tab.id)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeSubTab === tab.id
                ? 'bg-[#003BFF] text-white'
                : 'text-white/60 hover:text-white'
            }`}
          >
            {tab.label}
            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ background: activeSubTab === tab.id ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.1)' }}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <input
          type="text"
          placeholder="Search sellers by name or email..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full px-4 py-3 pl-10 rounded-xl text-white placeholder-white/40 bg-white/5" style={{ border: '1px solid rgba(255,255,255,0.1)' }}
        />
        <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-white/40" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
      </div>

      {/* Seller List */}
      <div className="space-y-3 max-h-[600px] overflow-y-auto">
        {filteredSellers.length === 0 ? (
          <div className="text-center py-12 text-white/40">
            <p className="font-medium mb-1">No {activeSubTab} sellers found</p>
            <p className="text-sm">{searchQuery ? 'Try adjusting your search' : 'No applications yet'}</p>
          </div>
        ) : (
          filteredSellers.map((seller) => (
            <SellerCard
              key={seller.uid}
              seller={seller}
              onApprove={onApprove}
              onDecline={setDeclineSeller}
              onSuspend={setSuspendSellerId}
              onReinstate={onReinstate}
              onView={setSelectedSeller}
              tierStyles={tierStyles}
              statusStyles={statusStyles}
            />
          ))
        )}
      </div>
    </div>
  );
}