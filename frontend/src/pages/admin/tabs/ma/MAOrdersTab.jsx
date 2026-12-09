import { useState, useEffect } from 'react';
import { formatKES } from '../../../../utils/formatters';

function OrderCard({ order, onClick, onRuleBuyer, onRuleSeller, statusStyles }) {
  const status = order.status || 'pending';
  const isDisputed = order.disputed;

  return (
    <button
      onClick={() => onClick(order)}
      className="w-full p-4 rounded-xl text-left transition-colors hover:bg-white/5" style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)' }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusStyles[status] || statusStyles.pending}`}>
              {isDisputed ? 'Disputed' : status}
            </span>
            {order.disputed && <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-orange-500/20 text-orange-400">Dispute</span>}
            <span className="text-white/40 text-[11px] ml-auto">{order.id?.slice(0, 8)}...</span>
          </div>
          <div className="flex items-center gap-3 text-sm text-white/70 flex-wrap">
            <span className="truncate">{order.listingTitle || 'Unknown Account'}</span>
            <span className="font-heading font-bold">{formatKES(order.amount || 0)}</span>
            <span>{order.buyerName || 'Unknown Buyer'}</span>
            <span>→</span>
            <span>{order.sellerName || 'Unknown Seller'}</span>
          </div>
          <p className="text-white/40 text-[11px] mt-1">{new Date(order.createdAt || Date.now()).toLocaleString()}</p>
        </div>
        {(status === 'disputed' || status === 'awaiting_admin') && (
          <div className="flex gap-2 shrink-0">
            <button onClick={(e) => { e.stopPropagation(); onRuleBuyer(order.id); }} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">Rule Buyer</button>
            <button onClick={(e) => { e.stopPropagation(); onRuleSeller(order.id); }} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors">Rule Seller</button>
          </div>
        )}
      </div>
    </button>
  );
}

function SkeletonOrderCard() {
  return (
    <div className="p-4 rounded-xl animate-pulse" style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)' }}>
      <div className="h-4 w-24 bg-white/10 rounded mb-2" />
      <div className="h-4 w-60 bg-white/10 rounded" />
      <div className="h-3 w-40 bg-white/10 rounded mt-1" />
    </div>
  );
}

const statusStyles = {
  pending: 'bg-yellow-500/20 text-yellow-400',
  paid: 'bg-blue-500/20 text-blue-400',
  verifying: 'bg-purple-500/20 text-purple-400',
  verified: 'bg-green-500/20 text-green-400',
  delivering: 'bg-blue-500/20 text-blue-400',
  disputed: 'bg-orange-500/20 text-orange-400',
  awaiting_admin: 'bg-red-500/20 text-red-400',
  completed: 'bg-gray-500/20 text-gray-400',
  cancelled: 'bg-gray-500/20 text-gray-400',
  expired: 'bg-red-500/20 text-red-400',
};

const statusOptions = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Paid' },
  { value: 'verifying', label: 'Verifying' },
  { value: 'verified', label: 'Verified' },
  { value: 'delivering', label: 'Delivering' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'awaiting_admin', label: 'Awaiting Admin' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'expired', label: 'Expired' },
];

export default function OrdersTab({ 
  data, 
  loading, 
  onRefresh, 
  currentStatus, 
  selectedOrder, 
  setSelectedOrder, 
  onRuleBuyer, 
  onRuleSeller 
}) {
  const handleRefresh = (status) => onRefresh(status);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1">
          {statusOptions.slice(0, 5).map(opt => (
            <div key={opt.value} className="h-10 px-3 bg-white/5 rounded-lg" />
          ))}
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonOrderCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Status Filter Chips */}
      <div className="flex flex-wrap gap-2">
        {statusOptions.map((opt) => (
          <button
            key={opt.value}
            onClick={() => handleRefresh(opt.value)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              currentStatus === opt.value
                ? 'bg-[#003BFF] text-white'
                : 'bg-white/5 text-white/70 hover:bg-white/10 hover:text-white'
            }`} style={{ border: currentStatus === opt.value ? 'none' : '1px solid rgba(255,255,255,0.1)' }}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Order List */}
      <div className="space-y-3 max-h-[700px] overflow-y-auto">
        {data.length === 0 ? (
          <div className="text-center py-12 text-white/40">
            <p className="font-medium mb-1">No orders found</p>
            <p className="text-sm">No {currentStatus !== 'all' ? currentStatus : ''} orders yet</p>
          </div>
        ) : (
          data.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              onClick={setSelectedOrder}
              onRuleBuyer={onRuleBuyer}
              onRuleSeller={onRuleSeller}
              statusStyles={statusStyles}
            />
          ))
        )}
      </div>
    </div>
  );
}