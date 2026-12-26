import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  getDashboardOverview,
  getDashboardSellers,
  getDashboardOrders,
  getDashboardPayouts,
  getDashboardListings,
  approveSeller,
  declineSeller as declineSellerRequest,
  suspendSeller,
  reinstateSeller,
  ruleInFavourOfBuyer,
  ruleInFavourOfSeller,
  markPayoutPaid,
  removeListing,
  flagListing,
  getSoldAccounts,
  getMAOrderDetail,
} from '../../services/marketplaceAdminService';
import SoldAccountsTab from './components/SoldAccountsTab';
import OverviewTab from './tabs/ma/MAOverviewTab';
import SellersTab from './tabs/ma/MASellersTab';
import OrdersTab from './tabs/ma/MAOrdersTab';
import PayoutsTab from './tabs/ma/MAPayoutsTab';
import ListingsTab from './tabs/ma/MAListingsTab';
import EmailCampaignComposer from './components/EmailCampaignComposer';
import OrderDetailModal from './modals/ma/MAOrderDetailModal';
import SellerDetailModal from './modals/ma/MASellerDetailModal';
import DeclineSellerModal from './modals/ma/MADeclineSellerModal';
import SuspendSellerModal from './modals/ma/MASuspendSellerModal';
import MarkPaidModal from './modals/ma/MAMarkPaidModal';
import toast from 'react-hot-toast';
import NoIndexMeta from '../../components/common/NoIndexMeta';

const DASHBOARD_ROOT = '/marketplace-admin/dashboard';
const TAB_IDS = ['overview', 'sellers', 'orders', 'sold-accounts', 'payouts', 'listings', 'campaigns'];

const EMPTY_PAYOUTS = { payouts: [], totalPending: 0, totalFees: 0, count: 0 };

function tabFromPath(pathname) {
  const segment = pathname.replace(DASHBOARD_ROOT, '').replace(/^\/+/, '').split('/')[0];
  return TAB_IDS.includes(segment) ? segment : 'overview';
}

function errorMessage(err, fallback) {
  return err?.response?.data?.message || err?.response?.data?.error || err?.message || fallback;
}

export default function MADashboardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [overviewData, setOverviewData] = useState(null);
  const [sellersData, setSellersData] = useState({ pending: [], approved: [], suspended: [] });
  const [ordersData, setOrdersData] = useState([]);
  const [payoutsData, setPayoutsData] = useState(EMPTY_PAYOUTS);
  const [listingsData, setListingsData] = useState([]);

  const [overviewLoading, setOverviewLoading] = useState(true);
  const [sellersLoading, setSellersLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [listingsLoading, setListingsLoading] = useState(true);

  const [overviewError, setOverviewError] = useState('');
  const [sellersError, setSellersError] = useState('');
  const [ordersError, setOrdersError] = useState('');
  const [payoutsError, setPayoutsError] = useState('');
  const [listingsError, setListingsError] = useState('');

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selectedSeller, setSelectedSeller] = useState(null);
  const [declineSeller, setDeclineSeller] = useState(null);
  const [suspendSellerId, setSuspendSellerId] = useState(null);
  const [markPaidOrder, setMarkPaidOrder] = useState(null);

  const activeTab = tabFromPath(location.pathname);
  const orderStatus = searchParams.get('status') || 'all';
  const listingStatus = searchParams.get('status') || 'active';
  const listingSearch = searchParams.get('q') || '';

  const setTab = (tabId) => {
    navigate(tabId === 'overview' ? DASHBOARD_ROOT : `${DASHBOARD_ROOT}/${tabId}`);
  };

  const setFilter = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const refreshOverview = async () => {
    setOverviewLoading(true);
    setOverviewError('');
    try {
      const payload = await getDashboardOverview();
      if (payload.success) setOverviewData(payload);
      else setOverviewError(payload.message || 'Unexpected response from the server.');
    } catch (err) {
      setOverviewError(errorMessage(err, 'Failed to load overview.'));
    } finally {
      setOverviewLoading(false);
    }
  };

  const refreshSellers = async (search) => {
    setSellersLoading(true);
    setSellersError('');
    try {
      const payload = await getDashboardSellers(search);
      if (payload.success) setSellersData(payload);
      else setSellersError(payload.message || 'Unexpected response from the server.');
    } catch (err) {
      setSellersError(errorMessage(err, 'Failed to load sellers.'));
    } finally {
      setSellersLoading(false);
    }
  };

  const refreshOrders = async (status) => {
    setOrdersLoading(true);
    setOrdersError('');
    try {
      const payload = await getDashboardOrders(status);
      if (payload.success) setOrdersData(payload.orders || []);
      else setOrdersError(payload.message || 'Unexpected response from the server.');
    } catch (err) {
      setOrdersError(errorMessage(err, 'Failed to load orders.'));
    } finally {
      setOrdersLoading(false);
    }
  };

  const refreshPayouts = async () => {
    setPayoutsLoading(true);
    setPayoutsError('');
    try {
      const payload = await getDashboardPayouts();
      if (payload.success) setPayoutsData(payload);
      else setPayoutsError(payload.message || 'Unexpected response from the server.');
    } catch (err) {
      setPayoutsError(errorMessage(err, 'Failed to load payouts.'));
    } finally {
      setPayoutsLoading(false);
    }
  };

  const refreshListings = async (status, search) => {
    setListingsLoading(true);
    setListingsError('');
    try {
      const payload = await getDashboardListings(status, search);
      if (payload.success) setListingsData(payload.listings || []);
      else setListingsError(payload.message || 'Unexpected response from the server.');
    } catch (err) {
      setListingsError(errorMessage(err, 'Failed to load listings.'));
    } finally {
      setListingsLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tab data fetch
    if (activeTab === 'overview') refreshOverview();
  }, [activeTab]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tab data fetch
    if (activeTab === 'sellers') refreshSellers();
  }, [activeTab]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tab data fetch
    if (activeTab === 'orders') refreshOrders(orderStatus);
  }, [activeTab, orderStatus]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tab data fetch
    if (activeTab === 'payouts') refreshPayouts();
  }, [activeTab]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tab data fetch
    if (activeTab === 'listings') refreshListings(listingStatus, listingSearch);
  }, [activeTab, listingStatus, listingSearch]);

  const handleApproveSeller = async (uid) => {
    try {
      const payload = await approveSeller(uid);
      if (payload.success) {
        toast.success('Seller approved');
        refreshSellers();
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to approve seller'));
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
      toast.error(errorMessage(err, 'Failed to decline seller'));
    }
  };

  const handleSuspendSeller = async (uid, reason) => {
    try {
      const payload = await suspendSeller(uid, reason);
      if (payload.success) {
        toast.success('Seller suspended');
        setSuspendSellerId(null);
        setSelectedSeller(null);
        refreshSellers();
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to suspend seller'));
    }
  };

  const handleReinstateSeller = async (uid) => {
    try {
      const payload = await reinstateSeller(uid);
      if (payload.success) {
        toast.success('Seller reinstated');
        setSelectedSeller(null);
        refreshSellers();
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to reinstate seller'));
    }
  };

  const handleRuleBuyer = async (orderId) => {
    try {
      const payload = await ruleInFavourOfBuyer(orderId);
      if (payload.success) {
        toast.success('Ruled in favor of buyer');
        setSelectedOrder(null);
        refreshOrders(orderStatus);
        refreshPayouts();
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to rule on dispute'));
    }
  };

  const handleRuleSeller = async (orderId) => {
    try {
      const payload = await ruleInFavourOfSeller(orderId);
      if (payload.success) {
        toast.success('Ruled in favor of seller');
        setSelectedOrder(null);
        refreshOrders(orderStatus);
        refreshPayouts();
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to rule on dispute'));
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
      toast.error(errorMessage(err, 'Failed to mark payout as paid'));
    }
  };

  const handleRemoveListing = async (listingId) => {
    try {
      const payload = await removeListing(listingId);
      if (payload.success) {
        toast.success('Listing removed');
        refreshListings(listingStatus, listingSearch);
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to remove listing'));
    }
  };

  const handleFlagListing = async (listingId) => {
    try {
      const payload = await flagListing(listingId);
      if (payload.success) {
        toast.success('Listing flagged');
        refreshListings(listingStatus, listingSearch);
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to flag listing'));
    }
  };

  // "Needs attention" items come from the lightweight overview payload; open
  // the modal straight away then swap in the full order detail once loaded.
  const openAttentionOrder = (order) => {
    if (!order?.id) return;
    setSelectedOrder(order);
    Promise.resolve(getMAOrderDetail(order.id))
      .then((payload) => {
        const full = payload?.order || payload;
        if (full && full.id) {
          setSelectedOrder((current) => (current && current.id === order.id ? full : current));
        }
      })
      .catch(() => {});
  };

  return (
    <div key={activeTab} className="ma-fade">
      <NoIndexMeta />
      {activeTab === 'overview' && (
        <OverviewTab
          data={overviewData}
          loading={overviewLoading}
          error={overviewError}
          onRefresh={refreshOverview}
          onNavigate={setTab}
          onOpenOrder={openAttentionOrder}
        />
      )}

      {activeTab === 'sellers' && (
        <SellersTab
          data={sellersData}
          loading={sellersLoading}
          error={sellersError}
          onRefresh={refreshSellers}
          onApprove={handleApproveSeller}
          onReinstate={handleReinstateSeller}
          setDeclineSeller={setDeclineSeller}
          setSuspendSellerId={setSuspendSellerId}
          setSelectedSeller={setSelectedSeller}
        />
      )}

      {activeTab === 'orders' && (
        <OrdersTab
          data={ordersData}
          loading={ordersLoading}
          error={ordersError}
          onRefresh={(status) => setFilter('status', status === 'all' ? '' : status)}
          currentStatus={orderStatus}
          setSelectedOrder={setSelectedOrder}
        />
      )}

      {activeTab === 'sold-accounts' && (
        <SoldAccountsTab
          fetchAccounts={getSoldAccounts}
          fetchOrderDetail={getMAOrderDetail}
        />
      )}

      {activeTab === 'payouts' && (
        <PayoutsTab
          data={payoutsData}
          loading={payoutsLoading}
          error={payoutsError}
          onRefresh={refreshPayouts}
          setMarkPaidOrder={setMarkPaidOrder}
        />
      )}

      {activeTab === 'listings' && (
        <ListingsTab
          data={listingsData}
          loading={listingsLoading}
          error={listingsError}
          onRefresh={(status, search) => {
            const next = new URLSearchParams();
            if (status && status !== 'all') next.set('status', status);
            if (search) next.set('q', search);
            setSearchParams(next, { replace: true });
          }}
          currentStatus={listingStatus}
          currentSearch={listingSearch}
          onRemove={handleRemoveListing}
          onFlag={handleFlagListing}
        />
      )}

      {activeTab === 'campaigns' && <EmailCampaignComposer />}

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
          seller={
            sellersData.approved.find((s) => s.uid === suspendSellerId) ||
            sellersData.suspended.find((s) => s.uid === suspendSellerId)
          }
          onClose={() => setSuspendSellerId(null)}
          onConfirm={handleSuspendSeller}
        />
      )}

      {markPaidOrder && (
        <MarkPaidModal
          payout={payoutsData.payouts.find((p) => p.id === markPaidOrder)}
          onClose={() => setMarkPaidOrder(null)}
          onConfirm={handleMarkPaid}
        />
      )}
    </div>
  );
}
