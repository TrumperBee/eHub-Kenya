import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { formatKES } from '../../../../utils/formatters';
import { getTierFromSalesCount } from '../../../../utils/sellerTier';
import AdminMessageModal from '../../components/AdminMessageModal';
import {
  CopyButton,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  StatusBadge,
  T,
  TierBadge,
  WhatsAppButton,
  formatDate,
} from '../../components/MAUI';

const SUB_TABS = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'suspended', label: 'Suspended' },
];

function ActionButton({ children, variant = 'outline', color, onClick }) {
  const styles = {
    solid: { background: T.blue, color: '#FFFFFF', border: `1px solid ${T.blue}` },
    outline: {
      background: 'transparent',
      color: color || 'rgba(255,255,255,0.8)',
      border: `1px solid ${color || 'rgba(255,255,255,0.25)'}`,
    },
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-lg px-3 py-2.5 text-xs font-bold transition-opacity hover:opacity-90"
      style={styles[variant]}
    >
      {children}
    </button>
  );
}

function SellerCard({ seller, onApprove, onDecline, onSuspend, onReinstate, onView, onMessage }) {
  const [showReason, setShowReason] = useState(false);
  const status = seller.sellerStatus || seller.status || 'pending';
  const name = seller.displayName || seller.username || 'Unknown seller';
  const handle = seller.username ? `@${seller.username}` : '';
  const phone = seller.phoneNumber || seller.phone || '';
  const sales = Number(seller.completedSalesCount || 0);
  const tier = seller.tier || seller.sellerTier || getTierFromSalesCount(sales).label;
  const reason = seller.applicationReason || seller.applicationNote || '';
  const joined = seller.createdAt;
  const warnings = Math.max(0, Number(seller.warnings || 0));
  const joinedMs = joined ? new Date(joined).getTime() : NaN;
  const pendingHours =
    status === 'pending' && Number.isFinite(joinedMs)
      ? (Date.now() - joinedMs) / 3600000
      : 0;
  const pendingOverdue = pendingHours >= 24;

  return (
    <article
      className="ma-fade"
      style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="rounded-full flex items-center justify-center font-bold shrink-0"
            style={{ width: 40, height: 40, background: 'rgba(0,59,255,0.24)', color: '#B9CBFF', fontSize: 16 }}
          >
            {(seller.displayName || name)[0]?.toUpperCase() || 'S'}
          </div>
          <div className="min-w-0">
            <p className="font-bold text-white truncate" style={{ fontSize: '1rem' }}>{name}</p>
            <p className="text-xs truncate mt-0.5" style={{ color: T.muted }}>
              {handle || seller.email || 'No email on file'}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <TierBadge tier={tier} />
          <StatusBadge status={status} />
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>Phone</p>
        <div className="flex items-center gap-2 mt-1">
          <p className="font-bold font-mono truncate" style={{ fontSize: '1.15rem', color: phone ? '#FFFFFF' : T.muted }}>
            {phone || 'Not provided'}
          </p>
          {phone && <CopyButton value={phone} label="Copy phone" iconOnly />}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap mt-3 text-xs" style={{ color: T.secondary }}>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="clock" size={13} />
          Joined {formatDate(joined)}
        </span>
        <span style={{ color: 'rgba(255,255,255,0.2)' }}>•</span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="cart" size={13} />
          {sales} {sales === 1 ? 'sale' : 'sales'}
        </span>
        {status === 'approved' && (
          <>
            <span style={{ color: 'rgba(255,255,255,0.2)' }}>•</span>
            <span>{formatKES(seller.totalRevenue || 0)} volume</span>
          </>
        )}
      </div>

        {status === 'pending' && pendingOverdue && (
          <div
            className="mt-3 rounded-lg px-3 py-2 text-xs font-semibold flex items-center gap-2"
            style={{
              background: pendingHours >= 48 ? 'rgba(220,38,38,0.14)' : 'rgba(249,115,22,0.14)',
              border: `1px solid ${pendingHours >= 48 ? 'rgba(248,113,113,0.4)' : 'rgba(251,146,60,0.4)'}`,
              color: pendingHours >= 48 ? '#FCA5A5' : '#FDBA74',
            }}
          >
            <Icon name="clock" size={13} />
            Pending {Math.floor(pendingHours / 24)}d &middot; {pendingHours >= 48 ? 'overdue review' : 'review soon'}
          </div>
        )}

        {status !== 'pending' && warnings > 0 && (
          <div
            className="mt-3 rounded-lg px-3 py-2 text-xs font-semibold flex items-center justify-between gap-2"
            style={{
              background: warnings >= 2 ? 'rgba(220,38,38,0.14)' : 'rgba(249,115,22,0.14)',
              border: `1px solid ${warnings >= 2 ? 'rgba(248,113,113,0.4)' : 'rgba(251,146,60,0.4)'}`,
              color: warnings >= 2 ? '#FCA5A5' : '#FDBA74',
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon name="alert" size={13} />
              {warnings} of 3 warnings
            </span>
            <span className="font-normal" style={{ color: T.muted }}>
              {warnings >= 2 ? 'One more suspends the seller' : 'Overdue handover warning'}
            </span>
          </div>
        )}

      {status === 'pending' && reason && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowReason((open) => !open)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold"
            style={{ color: '#8FB0FF' }}
          >
            <Icon name={showReason ? 'chevronDown' : 'chevronRight'} size={13} />
            {showReason ? 'Hide application note' : 'View application note'}
          </button>
          {showReason && (
            <p
              className="mt-2 text-sm italic rounded-lg px-3 py-2.5"
              style={{
                background: 'rgba(255,255,255,0.04)',
                borderLeft: `3px solid rgba(255,255,255,0.18)`,
                color: T.secondary,
              }}
            >
              “{reason}”
            </p>
          )}
        </div>
      )}

      {status === 'suspended' && seller.suspensionReason && (
        <p className="mt-3 text-xs" style={{ color: 'rgba(248,113,113,0.85)' }}>
          Suspended: {seller.suspensionReason}
        </p>
      )}

      <div className="mt-4 space-y-2">
        {status === 'pending' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <ActionButton variant="solid" onClick={() => onApprove(seller.uid)}>Approve</ActionButton>
            <ActionButton variant="outline" color="#F87171" onClick={() => onDecline(seller)}>Decline</ActionButton>
          </div>
        )}

        {status === 'approved' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <ActionButton variant="outline" color="#FB923C" onClick={() => onSuspend(seller.uid)}>Suspend</ActionButton>
            <ActionButton variant="outline" onClick={() => onView(seller)}>View details</ActionButton>
          </div>
        )}

        {status === 'suspended' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <ActionButton variant="outline" color="#4ADE80" onClick={() => onReinstate(seller.uid)}>Reinstate</ActionButton>
            <ActionButton variant="outline" onClick={() => onView(seller)}>View details</ActionButton>
          </div>
        )}

        <button
          type="button"
          onClick={() => onMessage(seller)}
          disabled={!seller.uid}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: T.blue }}
        >
          <MessageCircle size={15} />
          Message seller
        </button>

        <WhatsAppButton
          phone={phone}
          message={`Hello ${seller.displayName || name}, this is eHub Market support regarding your seller account.`}
        />
      </div>
    </article>
  );
}

function SellerSkeleton() {
  return (
    <div style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <Skeleton style={{ width: 40, height: 40, borderRadius: '50%' }} />
          <div className="space-y-2">
            <Skeleton style={{ width: 140, height: 12 }} />
            <Skeleton style={{ width: 180, height: 9 }} />
          </div>
        </div>
        <Skeleton style={{ width: 58, height: 16, borderRadius: 99 }} />
      </div>
      <Skeleton className="mt-4" style={{ width: 120, height: 8 }} />
      <Skeleton className="mt-2" style={{ width: 170, height: 20 }} />
      <Skeleton className="mt-3" style={{ width: 220, height: 9 }} />
      <div className="grid grid-cols-2 gap-2 mt-4">
        <Skeleton style={{ height: 38, borderRadius: 8 }} />
        <Skeleton style={{ height: 38, borderRadius: 8 }} />
      </div>
      <Skeleton className="mt-2" style={{ height: 38, borderRadius: 8 }} />
    </div>
  );
}

export default function SellersTab({
  data,
  loading,
  error,
  onRefresh,
  onApprove,
  onReinstate,
  setDeclineSeller,
  setSuspendSellerId,
  setSelectedSeller,
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTab = searchParams.get('tab');
  const activeSubTab = SUB_TABS.some((tab) => tab.id === queryTab) ? queryTab : 'pending';
  const [searchQuery, setSearchQuery] = useState('');
  const [messageTarget, setMessageTarget] = useState(null);

  const counts = {
    pending: data?.pending?.length || 0,
    approved: data?.approved?.length || 0,
    suspended: data?.suspended?.length || 0,
  };

  const currentSellers = data?.[activeSubTab] || [];
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredSellers = normalizedQuery
    ? currentSellers.filter((seller) =>
        [seller.displayName, seller.username, seller.email, seller.phoneNumber]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(normalizedQuery))
      )
    : currentSellers;

  const changeSubTab = (tabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex gap-2">
          {SUB_TABS.map((tab) => (
            <Skeleton key={tab.id} style={{ width: 100, height: 36, borderRadius: 99 }} />
          ))}
        </div>
        <Skeleton style={{ height: 44, borderRadius: 10 }} />
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <SellerSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-0.5">
          {SUB_TABS.map((tab) => {
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => changeSubTab(tab.id)}
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[11px] font-bold uppercase tracking-wide transition-colors whitespace-nowrap"
                style={
                  active
                    ? { background: T.blue, color: '#FFFFFF', border: `1px solid ${T.blue}` }
                    : {
                        background: 'transparent',
                        color: T.secondary,
                        border: `1px solid ${T.border}`,
                      }
                }
              >
                {tab.label}
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px]"
                  style={{ background: active ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)' }}
                >
                  {counts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onRefresh(searchQuery)}
          className="p-2.5 rounded-lg shrink-0"
          style={{ background: 'rgba(255,255,255,0.06)', border: `1px solid ${T.border}`, color: T.secondary }}
          aria-label="Refresh sellers"
        >
          <Icon name="refresh" size={15} />
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={() => onRefresh(searchQuery)} />}

      <div className="relative">
        <Icon
          name="search"
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2"
          style={{ color: T.muted }}
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search by name, email or phone"
          className="w-full rounded-lg pl-9 pr-3 py-2.5 text-sm text-white placeholder-white/30 outline-none focus:ring-1"
          style={{ background: T.card, border: `1px solid ${T.border}`, '--tw-ring-color': T.blue }}
        />
      </div>

      <div className="space-y-3">
        {filteredSellers.length === 0 ? (
          <EmptyState
            icon={activeSubTab === 'pending' ? 'userPlus' : 'users'}
            title={`No ${activeSubTab} sellers`}
            description={
              normalizedQuery
                ? 'No seller matches your search. Try a different name, email or phone number.'
                : activeSubTab === 'pending'
                  ? 'New seller applications will appear here for review.'
                  : `There are no ${activeSubTab} sellers right now.`
            }
            actionLabel="Refresh"
            onAction={() => onRefresh(searchQuery)}
          />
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
              onMessage={setMessageTarget}
            />
          ))
        )}
      </div>

      {messageTarget && (
        <AdminMessageModal
          theme="dark"
          parties={[
            {
              role: 'seller',
              uid: messageTarget.uid,
              name: messageTarget.displayName || messageTarget.username || 'Seller',
              username: messageTarget.username || '',
              email: messageTarget.email || '',
            },
          ]}
          initialRole="seller"
          onClose={() => setMessageTarget(null)}
        />
      )}
    </div>
  );
}
