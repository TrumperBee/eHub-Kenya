import { useState, useEffect } from 'react';
import { getDashboardOverview, getDashboardSellers, getDashboardOrders, getDashboardPayouts, getDashboardListings, approveSeller, declineSeller as declineSellerRequest, suspendSeller, reinstateSeller, ruleInFavourOfBuyer, ruleInFavourOfSeller, markPayoutPaid, removeListing, flagListing } from '../../services/marketplaceAdminService';
import OverviewTab from './tabs/ma/MAOverviewTab';
import SellersTab from './tabs/ma/MASellersTab';
import OrdersTab from './tabs/ma/MAOrdersTab';
import PayoutsTab from './tabs/ma/MAPayoutsTab';
import ListingsTab from './tabs/ma/MAListingsTab';
import OrderDetailModal from './modals/ma/MAOrderDetailModal';
import SellerDetailModal from './modals/ma/MASellerDetailModal';
import DeclineSellerModal from './modals/ma/MADeclineSellerModal';
import SuspendSellerModal from './modals/ma/MASuspendSellerModal';
import MarkPaidModal from './modals/ma/MAMarkPaidModal';
import toast from 'react-hot-toast';

const MA_TABS = [
  { id: 'overview', label: 'Overview', icon: 'Home' },
  { id: 'sellers', label: 'Sellers', icon: 'Users' },
  { id: 'orders', label: 'Orders', icon: 'ShoppingCart' },
  { id: 'payouts', label: 'Payouts', icon: 'Wallet' },
  { id: 'listings', label: 'Listings', icon: 'Package' },
];

export default function MADashboardPage() {
  const [searchParams, setSearchParams] = useState(new URLSearchParams());
  const [overviewData, setOverviewData] = useState(null);
  const [sellersData, setSellersData] = useState({ pending: [], approved: [], suspended: [] });
  const [ordersData, setOrdersData] = useState([]);
  const [payoutsData, setPayoutsData] = useState({ payouts: [], totalPending: 0, totalFees: 0, count: 0 });
  const [listingsData, setListingsData] = useState([]);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [sellersLoading, setSellersLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selectedSeller, setSelectedSeller] = useState(null);
  const [declineSeller, setDeclineSeller] = useState(null);
  const [suspendSellerId, setSuspendSellerId] = useState(null);
  const [markPaidOrder, setMarkPaidOrder] = useState(null);

  const activeTab = searchParams.get('tab') || 'overview';

  const refreshOverview = async () => {
    try {
      const payload = await getDashboardOverview();
      if (payload.success) setOverviewData(payload);
    } catch (err) {
      toast.error('Failed to load overview');
    } finally {
      setOverviewLoading(false);
    }
  };

  const refreshSellers = async (search) => {
    try {
      const payload = await getDashboardSellers(search);
      if (payload.success) setSellersData(payload);
    } catch (err) {
      toast.error('Failed to load sellers');
    } finally {
      setSellersLoading(false);
    }
  };

  const refreshOrders = async (status) => {
    try {
      const payload = await getDashboardOrders(status);
      if (payload.success) setOrdersData(payload.orders || []);
    } catch (err) {
      toast.error('Failed to load orders');
    } finally {
      setOrdersLoading(false);
    }
  };

  const refreshPayouts = async () => {
    try {
      const payload = await getDashboardPayouts();
      if (payload.success) setPayoutsData(payload);
    } catch (err) {
      toast.error('Failed to load payouts');
    } finally {
      setPayoutsLoading(false);
    }
  };

  const refreshListings = async (status, search) => {
    try {
      const payload = await getDashboardListings(status, search);
      if (payload.success) setListingsData(payload.listings || []);
    } catch (err) {
      toast.error('Failed to load listings');
    } finally {
      setListingsLoading(false);
    }
  };

  useEffect(() => {
    refreshOverview();
  }, []);

  useEffect(() => {
    refreshSellers();
  }, [activeTab]);

  useEffect(() => {
    const status = searchParams.get('orderStatus') || 'all';
    refreshOrders(status);
  }, [activeTab, searchParams.get('orderStatus')]);

  useEffect(() => {
    refreshPayouts();
  }, [activeTab]);

  useEffect(() => {
    const status = searchParams.get('listingStatus') || 'active';
    const search = searchParams.get('listingSearch') || '';
    refreshListings(status, search);
  }, [activeTab, searchParams.get('listingStatus'), searchParams.get('listingSearch')]);

  const handleApproveSeller = async (uid) => {
    try {
      const payload = await approveSeller(uid);
      if (payload.success) {
        toast.success('Seller approved');
        refreshSellers();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to approve seller');
    }
  };

  const handleDeclineSeller = async (uid, reason) => {
    try {
      const payload = await declineSellerRequest(uid, reason);
      if (payload.success) {
        toast.success('Seller declined');
        setDeclineSeller(null);
        refreshSellers();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to decline seller');
    }
  };

  const handleSuspendSeller = async (uid, reason) => {
    try {
      const payload = await suspendSeller(uid, reason);
      if (payload.success) {
        toast.success('Seller suspended');
        setSuspendSellerId(null);
        refreshSellers();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to suspend seller');
    }
  };

  const handleReinstateSeller = async (uid) => {
    try {
      const payload = await reinstateSeller(uid);
      if (payload.success) {
        toast.success('Seller reinstated');
        refreshSellers();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to reinstate seller');
    }
  };

  const handleRuleBuyer = async (orderId) => {
    try {
      const payload = await ruleInFavourOfBuyer(orderId);
      if (payload.success) {
        toast.success('Ruled in favor of buyer');
        setSelectedOrder(null);
        refreshOrders(searchParams.get('orderStatus') || 'all');
        refreshPayouts();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to rule');
    }
  };

  const handleRuleSeller = async (orderId) => {
    try {
      const payload = await ruleInFavourOfSeller(orderId);
      if (payload.success) {
        toast.success('Ruled in favor of seller');
        setSelectedOrder(null);
        refreshOrders(searchParams.get('orderStatus') || 'all');
        refreshPayouts();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to rule');
    }
  };

  const handleMarkPaid = async (orderId) => {
    try {
      const payload = await markPayoutPaid(orderId);
      if (payload.success) {
        toast.success('Payout marked as paid');
        setMarkPaidOrder(null);
        refreshPayouts();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to mark paid');
    }
  };

  const handleRemoveListing = async (listingId) => {
    try {
      const payload = await removeListing(listingId);
      if (payload.success) {
        toast.success('Listing removed');
        refreshListings(searchParams.get('listingStatus') || 'active', searchParams.get('listingSearch') || '');
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to remove listing');
    }
  };

  const handleFlagListing = async (listingId) => {
    try {
      const payload = await flagListing(listingId);
      if (payload.success) {
        toast.success('Listing flagged');
        refreshListings(searchParams.get('listingStatus') || 'active', searchParams.get('listingSearch') || '');
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to flag listing');
    }
  };

  const setTab = (tabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    next.delete('orderStatus');
    next.delete('listingStatus');
    next.delete('listingSearch');
    setSearchParams(next);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-heading text-xl lg:text-2xl font-bold">Marketplace Admin</h1>
          <p className="text-white/50 text-sm mt-1">Manage sellers, orders, payouts, and listings</p>
        </div>
      </div>

      <div className="bg-white/5 rounded-xl p-2 mb-6 overflow-x-auto" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
        <nav className="flex items-center gap-1 min-w-max" aria-label="Dashboard sections">
          {MA_TABS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#003BFF] text-white'
                    : 'text-white/60 hover:text-white hover:bg-white/5'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === 'overview' && (
        <OverviewTab
          data={overviewData}
          loading={overviewLoading}
          onRefresh={refreshOverview}
        />
      )}

      {activeTab === 'sellers' && (
        <SellersTab
          data={sellersData}
          loading={sellersLoading}
          onRefresh={refreshSellers}
          onApprove={handleApproveSeller}
          onDecline={handleDeclineSeller}
          onSuspend={handleSuspendSeller}
          onReinstate={handleReinstateSeller}
          setDeclineSeller={setDeclineSeller}
          setSuspendSellerId={setSuspendSellerId}
          declineSeller={declineSeller}
          suspendSellerId={suspendSellerId}
          selectedSeller={selectedSeller}
          setSelectedSeller={setSelectedSeller}
        />
      )}

      {activeTab === 'orders' && (
        <OrdersTab
          data={ordersData}
          loading={ordersLoading}
          onRefresh={(status) => {
            const next = new URLSearchParams(searchParams);
            next.set('orderStatus', status || 'all');
            setSearchParams(next);
          }}
          currentStatus={searchParams.get('orderStatus') || 'all'}
          selectedOrder={selectedOrder}
          setSelectedOrder={setSelectedOrder}
          onRuleBuyer={handleRuleBuyer}
          onRuleSeller={handleRuleSeller}
        />
      )}

      {activeTab === 'payouts' && (
        <PayoutsTab
          data={payoutsData}
          loading={payoutsLoading}
          onRefresh={refreshPayouts}
          markPaidOrder={markPaidOrder}
          setMarkPaidOrder={setMarkPaidOrder}
          onMarkPaid={handleMarkPaid}
        />
      )}

      {activeTab === 'listings' && (
        <ListingsTab
          data={listingsData}
          loading={listingsLoading}
          onRefresh={(status, search) => {
            const next = new URLSearchParams(searchParams);
            if (status) next.set('listingStatus', status);
            else next.delete('listingStatus');
            if (search) next.set('listingSearch', search);
            else next.delete('listingSearch');
            setSearchParams(next);
          }}
          currentStatus={searchParams.get('listingStatus') || 'active'}
          currentSearch={searchParams.get('listingSearch') || ''}
          onRemove={handleRemoveListing}
          onFlag={handleFlagListing}
        />
      )}

      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onRuleBuyer={handleRuleBuyer}
          onRuleSeller={handleRuleSeller}
        />
      )}

      {selectedSeller && (
        <SellerDetailModal
          seller={selectedSeller}
          onClose={() => setSelectedSeller(null)}
          onSuspend={handleSuspendSeller}
          onReinstate={handleReinstateSeller}
        />
      )}

      {declineSeller && (
        <DeclineSellerModal
          seller={declineSeller}
          onClose={() => setDeclineSeller(null)}
          onConfirm={handleDeclineSeller}
        />
      )}

      {suspendSellerId && (
        <SuspendSellerModal
          seller={sellersData.approved.find(s => s.uid === suspendSellerId) || sellersData.suspended.find(s => s.uid === suspendSellerId)}
          onClose={() => setSuspendSellerId(null)}
          onConfirm={handleSuspendSeller}
        />
      )}

      {markPaidOrder && (
        <MarkPaidModal
          payout={payoutsData.payouts.find(p => p.id === markPaidOrder)}
          onClose={() => setMarkPaidOrder(null)}
          onConfirm={handleMarkPaid}
        />
      )}
    </div>
  );
}