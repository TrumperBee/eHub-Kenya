import { useState, useEffect } from 'react';
import { formatKES } from '../../../../utils/formatters';

export default function OrderDetailModal({ order, onClose, onRuleBuyer, onRuleSeller }) {
  const [disputeDetails, setDisputeDetails] = useState(null);

  useEffect(() => {
    if (order.disputeDetails) {
      setDisputeDetails(order.disputeDetails);
    }
  }, [order]);

  const statusColors = {
    pending: 'text-yellow-400',
    paid: 'text-blue-400',
    verifying: 'text-purple-400',
    verified: 'text-green-400',
    delivering: 'text-blue-400',
    disputed: 'text-orange-400',
    awaiting_admin: 'text-red-400',
    completed: 'text-gray-400',
    cancelled: 'text-gray-400',
    expired: 'text-red-400',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 lg:p-0 bg-black/80" onClick={onClose}>
      <div className="bg-[#001E7A] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" style={{ border: '1px solid rgba(255,255,255,0.1)' }} onClick={(e) => e.stopPropagation()}>
        <div className="p-4 lg:p-6 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <h2 className="font-heading text-xl font-bold">Order Details</h2>
          <button onClick={onClose} className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div className="p-4 lg:p-6 space-y-6">
          {/* Order Header */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="font-heading text-lg font-bold">{order.listingTitle || 'Unknown Account'}</p>
              <p className="text-white/50 text-sm">Order ID: {order.id}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className={`px-3 py-1 rounded-lg text-sm font-bold ${statusColors[order.status] || 'text-white/70'}`}>
                {order.disputed ? 'Disputed' : order.status}
              </span>
            </div>
          </div>

          {/* Amount */}
          <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-white/50 text-sm">Total Amount</p>
                <p className="font-heading text-2xl font-bold">{formatKES(order.amount || 0)}</p>
              </div>
              <div className="border-l" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                <p className="text-white/50 text-sm">Platform Fee</p>
                <p className="font-heading text-2xl font-bold">{formatKES(order.platformFee || 0)}</p>
              </div>
              <div className="border-l" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                <p className="text-white/50 text-sm">Seller Receives</p>
                <p className="font-heading text-2xl font-bold text-green-400">{formatKES((order.amount || 0) - (order.platformFee || 0))}</p>
              </div>
            </div>
          </div>

          {/* Buyer & Seller Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-sm mb-3">Buyer</p>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-heading font-bold" style={{ background: 'rgba(0,59,255,0.3)' }}>
                  {order.buyerName?.[0] || 'B'}
                </div>
                <div>
                  <p className="font-medium">{order.buyerName || 'Unknown'}</p>
                  <p className="text-white/50 text-sm">{order.buyerEmail || ''}</p>
                </div>
              </div>
            </div>
            <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <p className="text-white/50 text-sm mb-3">Seller</p>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-heading font-bold" style={{ background: 'rgba(0,59,255,0.3)' }}>
                  {order.sellerName?.[0] || 'S'}
                </div>
                <div>
                  <p className="font-medium">{order.sellerName || 'Unknown'}</p>
                  <p className="text-white/50 text-sm">{order.sellerEmail || ''}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Timeline */}
          <div>
            <h3 className="font-heading font-bold mb-3">Timeline</h3>
            <div className="space-y-3">
              {[
                { label: 'Order Created', time: order.createdAt, icon: '📝', completed: true },
                { label: 'Payment Received', time: order.paidAt, icon: '💰', completed: !!order.paidAt },
                { label: 'Verification Started', time: order.verificationStartedAt, icon: '🔍', completed: !!order.verificationStartedAt },
                { label: 'Credentials Verified', time: order.verifiedAt, icon: '✅', completed: !!order.verifiedAt },
                { label: 'Delivery Started', time: order.deliveryStartedAt, icon: '📦', completed: !!order.deliveryStartedAt },
                { label: 'Completed', time: order.completedAt, icon: '🎉', completed: !!order.completedAt },
              ].map((event, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="flex flex-col items-center">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm ${event.completed ? 'bg-green-500/30 text-green-400' : 'bg-white/10 text-white/40'}`}>
                      {event.icon}
                    </div>
                    {i < 5 && <div className="w-0.5 h-16 mt-1" style={{ background: 'rgba(255,255,255,0.1)' }} />}
                  </div>
                  <div className="flex-1 pt-1">
                    <p className={`font-medium ${event.completed ? 'text-white' : 'text-white/50'}`}>{event.label}</p>
                    <p className="text-white/40 text-sm">{event.time ? new Date(event.time).toLocaleString() : '—'}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dispute Details */}
          {disputeDetails && (
            <div className="bg-orange-500/10 rounded-xl p-4" style={{ border: '1px solid rgba(249,115,22,0.3)' }}>
              <h3 className="font-heading font-bold text-orange-400 mb-3 flex items-center gap-2">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                Dispute Details
              </h3>
              <div className="space-y-2">
                <div>
                  <p className="text-white/50 text-sm">Opened by</p>
                  <p className="font-medium">{disputeDetails.openedBy === 'buyer' ? 'Buyer' : 'Seller'}</p>
                </div>
                <div>
                  <p className="text-white/50 text-sm">Reason</p>
                  <p className="text-white">{disputeDetails.reason || 'No reason provided'}</p>
                </div>
                <div>
                  <p className="text-white/50 text-sm">Opened</p>
                  <p className="text-white">{new Date(disputeDetails.createdAt).toLocaleString()}</p>
                </div>
              </div>
            </div>
          )}

          {/* Admin Actions */}
          {(order.status === 'disputed' || order.status === 'awaiting_admin') && (
            <div className="bg-white/5 rounded-xl p-4 pt-0" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <h3 className="font-heading font-bold mb-3 px-4">Admin Actions</h3>
              <div className="grid grid-cols-2 gap-3 px-4 pb-4">
                <button onClick={() => onRuleBuyer(order.id)} className="px-4 py-3 rounded-xl font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">
                  Rule in Favor of Buyer
                </button>
                <button onClick={() => onRuleSeller(order.id)} className="px-4 py-3 rounded-xl font-bold bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors">
                  Rule in Favor of Seller
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}