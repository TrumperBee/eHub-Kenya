import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, query, where, onSnapshot, getCountFromServer, orderBy, limit } from 'firebase/firestore';
import axios from 'axios';
import toast from 'react-hot-toast';
import { db } from '../../services/firebase';
import MALayout from '../../components/admin/MALayout';
import { BACKEND_URL } from '../../utils/constants';
import { formatKES, formatDate, formatRelativeTime } from '../../utils/formatters';
import { sellerPayout, platformFee, PLATFORM_FEE_RATE } from '../../utils/payouts';
import { getUserContact } from '../../services/userContactService';
import { doc, getDoc } from 'firebase/firestore';
import { useMA } from '../../context/MarketplaceAdminContext';
import {
  LayoutDashboard,
  Users,
  ShoppingCart,
  DollarSign,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Eye,
  Gavel,
  Banknote,
  Copy,
  MessageCircle,
  Loader2,
  X,
  Filter,
  ChevronDown,
} from 'lucide-react';
import { approveSeller, declineSeller, suspendSeller, getPendingSellers, getApprovedSellers, getOrders, ruleInFavourOfBuyer, ruleInFavourOfSeller, getPendingPayouts, markPayoutPaid, getOverviewStats, getRecentActivity } from '../../services/marketplaceAdminService';

const STATUS_COLORS = {
  pending_payment: 'text-yellow-400 bg-yellow-900/30',
  awaiting_seller_delivery: 'text-blue-400 bg-blue-900/30',
  verification_started: 'text-purple-400 bg-purple-900/30',
  completed: 'text-green-400 bg-green-900/30',
  disputed: 'text-red-400 bg-red-900/30',
  payment_failed: 'text-gray-400 bg-gray-900/30',
};

const STATUS_LABELS = {
  pending_payment: 'Pending Payment',
  awaiting_seller_delivery: 'Awaiting Delivery',
  verification_started: 'Verification',
  completed: 'Completed',
  disputed: 'Disputed',
  payment_failed: 'Payment Failed',
};

export default function MADashboardPage() {
  const { admin } = useMA();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab') || 'overview';
  const setTab = (id) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', id);
    setSearchParams(next, { replace: true });
  };

  // Overview state
  const [overviewStats, setOverviewStats] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);
  const [overviewLoading, setOverviewLoading] = useState(true);

  // Sellers state
  const [pendingSellers, setPendingSellers] = useState([]);
  const [approvedSellers, setApprovedSellers] = useState([]);
  const [sellersLoading, setSellersLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);

  // Orders state
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [orderFilter, setOrderFilter] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState(null);

  // Payouts state
  const [payouts, setPayouts] = useState([]);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [payingPayout, setPayingPayout] = useState(null);

  // Load overview data
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [stats, activity] = await Promise.all([
          getOverviewStats(),
          getRecentActivity(),
        ]);
        if (active) {
          setOverviewStats(stats);
          setRecentActivity(activity || []);
        }
      } catch (err) {
        console.error('Overview load error:', err);
      } finally {
        if (active) setOverviewLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  // Load sellers
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [pending, approved] = await Promise.all([
          getPendingSellers(),
          getApprovedSellers(),
        ]);
        if (active) {
          setPendingSellers(pending || []);
          setApprovedSellers(approved || []);
        }
      } catch (err) {
        console.error('Sellers load error:', err);
      } finally {
        if (active) setSellersLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  // Load orders
  useEffect(() => {
    let active = true;
    setOrdersLoading(true);
    async function load() {
      try {
        const status = orderFilter === 'all' ? null : orderFilter;
        const data = await getOrders(status);
        if (active) setOrders(data || []);
      } catch (err) {
        console.error('Orders load error:', err);
      } finally {
        if (active) setOrdersLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [orderFilter]);

  // Load payouts
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await getPendingPayouts();
        if (active) setPayouts(data || []);
      } catch (err) {
        console.error('Payouts load error:', err);
      } finally {
        if (active) setPayoutsLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  // Seller actions
  const handleApprove = async (uid) => {
    setActionLoading(uid);
    try {
      const res = await approveSeller(uid);
      if (res.success) {
        toast.success('Seller approved');
        // Refresh
        const pending = await getPendingSellers();
        setPendingSellers(pending || []);
        const approved = await getApprovedSellers();
        setApprovedSellers(approved || []);
      } else {
        toast.error(res.error || 'Failed to approve');
      }
    } catch (err) {
      toast.error('Failed to approve seller');
    } finally {
      setActionLoading(null);
    }
  };

  const handleDecline = async (uid) => {
    setActionLoading(uid);
    try {
      const res = await declineSeller(uid);
      if (res.success) {
        toast.success('Seller declined');
        const pending = await getPendingSellers();
        setPendingSellers(pending || []);
      } else {
        toast.error(res.error || 'Failed to decline');
      }
    } catch (err) {
      toast.error('Failed to decline seller');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSuspend = async (uid) => {
    setActionLoading(uid);
    try {
      const res = await suspendSeller(uid);
      if (res.success) {
        toast.success('Seller suspended');
        const approved = await getApprovedSellers();
        setApprovedSellers(approved || []);
      } else {
        toast.error(res.error || 'Failed to suspend');
      }
    } catch (err) {
      toast.error('Failed to suspend seller');
    } finally {
      setActionLoading(null);
    }
  };

  // Order actions
  const handleRuleBuyer = async (orderId) => {
    try {
      const res = await ruleInFavourOfBuyer(orderId);
      if (res.success) {
        toast.success('Ruled in favour of buyer');
        const data = await getOrders(orderFilter === 'all' ? null : orderFilter);
        setOrders(data || []);
        setSelectedOrder(null);
      } else {
        toast.error(res.error || 'Failed');
      }
    } catch (err) {
      toast.error('Failed to rule');
    }
  };

  const handleRuleSeller = async (orderId) => {
    try {
      const res = await ruleInFavourOfSeller(orderId);
      if (res.success) {
        toast.success('Ruled in favour of seller');
        const data = await getOrders(orderFilter === 'all' ? null : orderFilter);
        setOrders(data || []);
        setSelectedOrder(null);
      } else {
        toast.error(res.error || 'Failed');
      }
    } catch (err) {
      toast.error('Failed to rule');
    }
  };

  // Payout actions
  const handleMarkPaid = async (orderId) => {
    setPayingPayout(orderId);
    try {
      const res = await markPayoutPaid(orderId);
      if (res.success) {
        toast.success('Marked as paid');
        const data = await getPendingPayouts();
        setPayouts(data || []);
      } else {
        toast.error(res.error || 'Failed');
      }
    } catch (err) {
      toast.error('Failed to mark paid');
    } finally {
      setPayingPayout(null);
    }
  };

  const handleCopyPhone = async (phone) => {
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(String(phone).replace(/\s+/g, ''));
      toast.success('M-Pesa number copied');
    } catch {
      toast.error('Could not copy — long-press to copy');
    }
  };

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'all') return orders;
    return orders.filter((o) => o.status === orderFilter);
  }, [orders, orderFilter]);

  const statCards = [
    {
      label: 'Active Listings',
      value: overviewStats?.activeListings ?? (overviewLoading ? '...' : '0'),
      icon: TrendingUp,
      tone: 'blue',
    },
    {
      label: 'Pending Approvals',
      value: overviewStats?.pendingApprovals ?? (overviewLoading ? '...' : '0'),
      icon: AlertCircle,
      tone: 'gold',
    },
    {
      label: 'Orders Today',
      value: overviewStats?.ordersToday ?? (overviewLoading ? '...' : '0'),
      icon: ShoppingCart,
      tone: 'green',
    },
    {
      label: 'Revenue Today',
      value: overviewStats?.revenueToday ? formatKES(overviewStats.revenueToday) : (overviewLoading ? '...' : 'KES 0'),
      icon: Banknote,
      tone: 'blue',
    },
  ];

  return (
    <MALayout>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h2 className="font-heading text-xl font-bold text-white">Marketplace Admin</h2>
          <p className="text-gray-500 text-sm mt-0.5">Back-office control centre</p>
        </div>

        {/* Overview Tab */}
        {tabParam === 'overview' && (
          <div className="space-y-6">
            {/* Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {statCards.map((card) => (
                <div
                  key={card.label}
                  className="bg-[#001E7A] border border-white/10 rounded-xl p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{card.label}</p>
                      <p className="font-heading text-2xl font-bold text-white mt-1 truncate">{card.value}</p>
                    </div>
                    <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'rgba(0,59,255,0.15)', color: '#003BFF' }}>
                      <card.icon size={20} />
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Recent Activity */}
            <div className="bg-[#001E7A] border border-white/10 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="font-heading text-base font-bold text-white">Recent Activity</h3>
                <button
                  onClick={() => {
                    setOverviewLoading(true);
                    getRecentActivity().then((a) => { setRecentActivity(a || []); setOverviewLoading(false); });
                  }}
                  disabled={overviewLoading}
                  className="text-xs text-gray-400 hover:text-white flex items-center gap-1"
                >
                  <RefreshCw size={12} className={overviewLoading ? 'animate-spin' : ''} />
                  Refresh
                </button>
              </div>
              <div className="divide-y divide-white/5">
                {recentActivity.length === 0 ? (
                  <div className="p-8 text-center text-gray-500">
                    <Clock size={32} className="mx-auto mb-2 opacity-30" />
                    <p>No recent activity</p>
                  </div>
                ) : (
                  recentActivity.slice(0, 10).map((activity, idx) => (
                    <div key={`${activity.id}-${idx}`} className="px-5 py-4 flex items-center gap-4">
                      <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ background: 'rgba(0,59,255,0.15)' }}>
                        <Clock size={14} className="text-konami-blue" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">{activity.message}</p>
                        <p className="text-[11px] text-gray-500 mt-0.5">{formatRelativeTime(activity.createdAt)}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Sellers Tab */}
        {tabParam === 'sellers' && (
          <div className="space-y-6">
            {/* Pending Sellers */}
            <div className="bg-[#001E7A] border border-white/10 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="font-heading text-base font-bold text-white">
                  Pending Approvals
                  <span className="ml-2 px-2 py-0.5 text-[10px] font-bold rounded-full bg-yellow-900/50 text-yellow-400">
                    {pendingSellers.length}
                  </span>
                </h3>
              </div>
              <div className="divide-y divide-white/5">
                {sellersLoading ? (
                  <div className="p-8 text-center"><div className="animate-spin rounded-full h-6 w-6 border-2 border-konami-blue border-t-transparent mx-auto" /></div>
                ) : pendingSellers.length === 0 ? (
                  <div className="p-8 text-center text-gray-500">
                    <CheckCircle2 size={32} className="mx-auto mb-2 text-green-500" />
                    <p>No pending sellers</p>
                  </div>
                ) : (
                  pendingSellers.map((seller) => (
                    <div key={seller.uid} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-white truncate">@{seller.username}</p>
                        <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-gray-500">
                          <span>{seller.phoneNumber ? `+${seller.phoneNumber}` : 'No phone'}</span>
                          <span>•</span>
                          <span>Joined {formatDate(seller.createdAt)}</span>
                          <span>•</span>
                          <span>{seller.listingsCount || 0} listings</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleApprove(seller.uid)}
                          disabled={actionLoading === seller.uid}
                          className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg text-white transition-colors disabled:opacity-60"
                          style={{ background: '#16A34A' }}
                        >
                          {actionLoading === seller.uid ? <Loader2 size={12} className="animate-spin" /> : 'APPROVE'}
                        </button>
                        <button
                          onClick={() => handleDecline(seller.uid)}
                          disabled={actionLoading === seller.uid}
                          className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg text-white transition-colors disabled:opacity-60"
                          style={{ background: '#C8102E' }}
                        >
                          {actionLoading === seller.uid ? <Loader2 size={12} className="animate-spin" /> : 'DECLINE'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Approved Sellers */}
            <div className="bg-[#001E7A] border border-white/10 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10">
                <h3 className="font-heading text-base font-bold text-white">
                  Approved Sellers
                  <span className="ml-2 px-2 py-0.5 text-[10px] font-bold rounded-full bg-green-900/50 text-green-400">
                    {approvedSellers.length}
                  </span>
                </h3>
              </div>
              <div className="divide-y divide-white/5">
                {approvedSellers.length === 0 ? (
                  <div className="p-8 text-center text-gray-500"><p>No approved sellers yet</p></div>
                ) : (
                  approvedSellers.map((seller) => (
                    <div key={seller.uid} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-white truncate">@{seller.username}</p>
                        <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-gray-500">
                          <span>{seller.phoneNumber ? `+${seller.phoneNumber}` : 'No phone'}</span>
                          <span>•</span>
                          <span>{seller.completedSalesCount || 0} sales</span>
                          <span>•</span>
                          <span>{seller.sellerStatus || 'approved'}</span>
                        </div>
                      </div>
                      <button
                        onClick={() => handleSuspend(seller.uid)}
                        disabled={actionLoading === seller.uid}
                        className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg text-white transition-colors disabled:opacity-60 self-start"
                        style={{ background: '#C8102E' }}
                      >
                        {actionLoading === seller.uid ? <Loader2 size={12} className="animate-spin" /> : 'SUSPEND'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Orders Tab */}
        {tabParam === 'orders' && (
          <div className="space-y-6">
            {/* Filters */}
            <div className="bg-[#001E7A] border border-white/10 rounded-xl p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Filter size={16} className="text-gray-500" />
                <select
                  value={orderFilter}
                  onChange={(e) => setOrderFilter(e.target.value)}
                  className="bg-[#001450] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-konami-blue"
                >
                  <option value="all">All Statuses</option>
                  <option value="awaiting_seller_delivery">Awaiting Delivery</option>
                  <option value="verification_started">Verification</option>
                  <option value="completed">Completed</option>
                  <option value="disputed">Disputed</option>
                  <option value="payment_failed">Payment Failed</option>
                </select>
                <span className="text-[11px] text-gray-500 ml-auto">{filteredOrders.length} orders</span>
              </div>
            </div>

            {/* Orders List */}
            <div className="bg-[#001E7A] border border-white/10 rounded-xl overflow-hidden">
              <div className="divide-y divide-white/5">
                {ordersLoading ? (
                  <div className="p-8 text-center"><div className="animate-spin rounded-full h-6 w-6 border-2 border-konami-blue border-t-transparent mx-auto" /></div>
                ) : filteredOrders.length === 0 ? (
                  <div className="p-8 text-center text-gray-500"><p>No orders found</p></div>
                ) : (
                  filteredOrders.map((order) => (
                    <div
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      className="px-5 py-4 hover:bg-white/5 transition-colors cursor-pointer"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-white truncate">{order.listingTitle || 'Listing'}</p>
                          <p className="text-[11px] text-gray-500 mt-0.5 font-mono">#{String(order.id).slice(0, 8).toUpperCase()}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-heading text-lg font-bold text-white">{formatKES(order.amount)}</p>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${STATUS_COLORS[order.status] || 'text-gray-400 bg-gray-900/30'}`}>
                            {STATUS_LABELS[order.status] || order.status}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 mt-3 text-[11px] text-gray-500">
                        <span>Buyer: <span className="text-white font-medium">{order.buyerUsername || order.buyerDisplayName || '-'}</span></span>
                        <span>Seller: <span className="text-white font-medium">{order.sellerUsername || order.sellerDisplayName || '-'}</span></span>
                        <span>{formatRelativeTime(order.createdAt)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Order Detail Modal */}
        {selectedOrder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 lg:items-start lg:pt-16">
            <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#001E7A] border border-white/10 rounded-2xl">
              <div className="p-5 border-b border-white/10 flex items-center justify-between">
                <h3 className="font-heading text-lg font-bold text-white">Order Details</h3>
                <button onClick={() => setSelectedOrder(null)} className="p-1 text-gray-500 hover:text-white"><X size={24} /></button>
              </div>
              <div className="p-5 space-y-5">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase tracking-wider">Order ID</p>
                    <p className="font-mono text-sm text-white mt-0.5">#{String(selectedOrder.id).slice(0, 8).toUpperCase()}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase tracking-wider">Status</p>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${STATUS_COLORS[selectedOrder.status] || 'text-gray-400 bg-gray-900/30'}`}>
                      {STATUS_LABELS[selectedOrder.status] || selectedOrder.status}
                    </span>
                  </div>
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase tracking-wider">Amount</p>
                    <p className="font-heading text-lg font-bold text-white mt-0.5">{formatKES(selectedOrder.amount)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase tracking-wider">Created</p>
                    <p className="text-sm text-white mt-0.5">{formatDate(selectedOrder.createdAt)}</p>
                  </div>
                </div>

                <div className="border-t border-white/10 pt-5">
                  <p className="text-[11px] text-gray-500 uppercase tracking-wider mb-3">Participants</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-[#001450] rounded-lg p-4">
                      <p className="text-[11px] text-gray-500 uppercase tracking-wider">Buyer</p>
                      <p className="font-medium text-white mt-1">{selectedOrder.buyerUsername || selectedOrder.buyerDisplayName || '-'}</p>
                    </div>
                    <div className="bg-[#001450] rounded-lg p-4">
                      <p className="text-[11px] text-gray-500 uppercase tracking-wider">Seller</p>
                      <p className="font-medium text-white mt-1">{selectedOrder.sellerUsername || selectedOrder.sellerDisplayName || '-'}</p>
                    </div>
                  </div>
                </div>

                {/* Dispute actions */}
                {selectedOrder.status === 'disputed' && (
                  <div className="border-t border-white/10 pt-5">
                    <p className="text-[11px] text-gray-500 uppercase tracking-wider mb-3">Dispute Resolution</p>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        onClick={() => handleRuleBuyer(selectedOrder.id)}
                        className="py-2.5 px-4 text-sm font-bold uppercase tracking-wider rounded-lg text-white transition-colors"
                        style={{ background: '#003BFF' }}
                      >
                        <Gavel size={14} className="inline mr-1" />
                        Rule for Buyer
                      </button>
                      <button
                        onClick={() => handleRuleSeller(selectedOrder.id)}
                        className="py-2.5 px-4 text-sm font-bold uppercase tracking-wider rounded-lg text-white transition-colors"
                        style={{ background: '#16A34A' }}
                      >
                        <Gavel size={14} className="inline mr-1" />
                        Rule for Seller
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Payouts Tab */}
        {tabParam === 'payouts' && (
          <div className="space-y-6">
            <div className="bg-[#001E7A] border border-white/10 rounded-xl p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Total pending payouts</p>
                  <p className="font-heading text-3xl font-bold text-white mt-1">
                    {formatKES(payouts.reduce((sum, p) => sum + (p.payoutAmount || sellerPayout(p.amount)), 0))}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {payouts.length} completed {payouts.length === 1 ? 'sale' : 'sales'} waiting
                  </p>
                </div>
                <span className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#ECFDF5', color: '#047857' }}>
                  <DollarSign size={20} />
                </span>
              </div>
            </div>

            <div className="bg-[#001E7A] border border-white/10 rounded-xl overflow-hidden">
              <div className="divide-y divide-white/5">
                {payoutsLoading ? (
                  <div className="p-8 text-center"><div className="animate-spin rounded-full h-6 w-6 border-2 border-konami-blue border-t-transparent mx-auto" /></div>
                ) : payouts.length === 0 ? (
                  <div className="p-8 text-center text-gray-500">
                    <CheckCircle2 size={38} className="mx-auto mb-3 text-green-600" />
                    <p className="text-sm font-semibold text-white">All settled</p>
                    <p className="text-xs text-gray-500 mt-1">Every completed sale has been paid out to the seller.</p>
                  </div>
                ) : (
                  payouts.map((payout) => {
                    const fee = platformFee(payout.amount);
                    const payoutAmt = sellerPayout(payout.amount);
                    const isPaying = payingPayout === payout.id;
                    return (
                      <article key={payout.id} className="p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                          <div className="min-w-0">
                            <p className="font-heading text-sm font-bold text-white break-words">{payout.listingTitle || 'Listing'}</p>
                            <p className="text-[11px] font-mono text-gray-500 mt-0.5">#{String(payout.id).slice(0, 8).toUpperCase()} · {formatDate(payout.completedAt || payout.resolvedAt || payout.updatedAt || payout.createdAt)}</p>
                          </div>
                          <p className="text-xs text-gray-500">Buyer: <span className="font-semibold text-gray-400">{payout.buyerUsername || payout.buyerDisplayName || '-'}</span></p>
                        </div>

                        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                          <section className="rounded-lg bg-[#001450] p-4">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Seller · M-Pesa payout</p>
                            <p className="font-heading text-lg font-bold text-white mt-1 break-words">{payout.sellerDisplayName || payout.sellerUsername || 'Unknown'}</p>
                            {payout.sellerUsername && (
                              <p className="text-xs text-gray-500">@{payout.sellerUsername}</p>
                            )}

                            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mt-4">M-Pesa number</p>
                            <div className="flex items-center gap-2 mt-1">
                              <p className="font-heading text-2xl font-extrabold tracking-wide text-konami-blue break-words flex-1">
                                {payout.sellerPhone ? `+${payout.sellerPhone}` : 'Not on profile'}
                              </p>
                              {payout.sellerPhone && (
                                <button
                                  onClick={() => handleCopyPhone(payout.sellerPhone)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-konami-blue/30 bg-white/5 px-3 py-2 text-xs font-bold uppercase tracking-wide text-konami-blue transition-colors hover:bg-white/10"
                                >
                                  <Copy size={13} /> Copy
                                </button>
                              )}
                            </div>

                            {payout.sellerPhone && (
                              <a
                                href={`https://wa.me/254${payout.sellerPhone.replace(/^0/, '')}?text=Hi%2C%20your%20payout%20for%20order%20%23${String(payout.id).slice(0, 8).toUpperCase()}%20has%20been%20sent.%20Please%20confirm%20receipt.`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold uppercase tracking-wide text-white transition-colors hover:opacity-90 mt-3"
                                style={{ background: '#25D366' }}
                              >
                                <MessageCircle size={13} /> Confirm via WhatsApp
                              </a>
                            )}
                          </section>

                          <section className="rounded-lg border border-white/10 p-4">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <span className="text-gray-500">Sale amount</span>
                              <span className="font-semibold text-white whitespace-nowrap">{formatKES(payout.amount)}</span>
                            </div>
                            {PLATFORM_FEE_RATE > 0 && (
                              <div className="flex items-center justify-between gap-3 text-sm mt-2">
                                <span className="text-gray-500">Platform fee ({Math.round(PLATFORM_FEE_RATE * 100)}%)</span>
                                <span className="font-semibold text-konami-gold whitespace-nowrap">-{formatKES(fee)}</span>
                              </div>
                            )}

                            <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-end justify-between gap-3">
                              <div>
                                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Pay seller</p>
                                <p className="font-heading text-2xl font-extrabold text-green-500 mt-0.5">{formatKES(payoutAmt)}</p>
                                <p className="text-[11px] text-gray-500 mt-1">
                                  {PLATFORM_FEE_RATE > 0
                                    ? `Sale amount minus ${Math.round(PLATFORM_FEE_RATE * 100)}% platform fee.`
                                    : 'No platform fee — send the full sale amount.'}
                                </p>
                              </div>
                              <button
                                onClick={() => handleMarkPaid(payout.id)}
                                disabled={isPaying}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wide rounded-lg text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                                style={{ background: '#16A34A' }}
                              >
                                {isPaying ? <Loader2 size={13} className="animate-spin" /> : <Banknote size={13} />}
                                {isPaying ? 'Saving' : 'Mark as Paid'}
                              </button>
                            </div>
                          </section>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>

            <p className="text-[11px] text-gray-500 text-center">
              Payouts stay manual: send the “Pay seller” amount to the M-Pesa number shown, then mark it paid here. The seller is emailed and notified in-app once you mark it paid.
            </p>
          </div>
        )}
      </div>
    </MALayout>
  );
}