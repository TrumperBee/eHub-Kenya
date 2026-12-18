import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { formatKES } from '../../../../utils/formatters';
import AdminMessageModal from '../../components/AdminMessageModal';
import {
  CopyButton,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  StatusBadge,
  T,
  elapsedLabel,
} from '../../components/MAUI';

const partiesOfOrder = (order) =>
  [
    {
      role: 'buyer',
      uid: order.buyerId,
      name: order.buyerName || order.buyerUsername,
      username: order.buyerUsername,
      email: order.buyerEmail,
    },
    {
      role: 'seller',
      uid: order.sellerId,
      name: order.sellerName || order.sellerUsername,
      username: order.sellerUsername,
      email: order.sellerEmail,
    },
  ].filter((party) => party.uid);

const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'pending_payment', label: 'Pending Payment' },
  { value: 'awaiting_seller_delivery', label: 'Awaiting Seller Delivery' },
  { value: 'credentials_submitted', label: 'Account Details Submitted' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'completed', label: 'Completed' },
  { value: 'payment_failed', label: 'Payment Failed' },
  { value: 'expired', label: 'Expired' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'cancelled', label: 'Cancelled' },
];

const FIVE_HOURS = 5 * 60 * 60 * 1000;

function deliveryCountdown(order, now) {
  if (order.status !== 'awaiting_seller_delivery') return null;
  const startValue = order.paidAt || order.createdAt;
  if (!startValue) return null;
  const start = new Date(startValue).getTime();
  if (Number.isNaN(start)) return null;
  const remaining = start + FIVE_HOURS - now;
  const minutes = Math.max(0, Math.ceil(Math.abs(remaining) / 60000));
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const label = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  return {
    overdue: remaining <= 0,
    approaching: remaining <= 2 * 60 * 60 * 1000,
    text: remaining <= 0 ? `Overdue by ${label}` : `${label} until 5h warning`,
  };
}

function OrderCard({ order, onClick, onMessage, now }) {
  const status = order.disputed ? 'disputed' : order.status;
  const shortId = order.shortId || String(order.id || '').slice(0, 8).toUpperCase();
  const countdown = deliveryCountdown(order, now);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onClick(order)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick(order);
        }
      }}
      className="w-full text-left transition-colors hover:brightness-110 cursor-pointer ma-fade"
      style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-mono text-xs truncate max-w-[150px]" style={{ color: T.secondary }}>
            #{shortId}
          </span>
          <CopyButton value={shortId} label="Copy order ID" iconOnly />
        </div>
        <StatusBadge status={status} />
      </div>

      <div className="flex items-center gap-2 mt-3 text-sm min-w-0">
        <span className="truncate font-semibold" style={{ color: '#8FB0FF' }}>
          {order.buyerName || order.buyerUsername || 'Unknown buyer'}
        </span>
        <Icon name="arrowRight" size={14} className="shrink-0" style={{ color: T.muted }} />
        <span className="truncate font-semibold" style={{ color: '#8FB0FF' }}>
          {order.sellerName || order.sellerUsername || 'Unknown seller'}
        </span>
      </div>

      <div className="flex items-end justify-between gap-3 mt-3">
        <p className="font-bold text-white" style={{ fontSize: '1.1rem' }}>
          {formatKES(order.amount || 0)}
        </p>
        <p className="text-[11px] shrink-0" style={{ color: T.muted }}>
          {elapsedLabel(order.createdAt)}
        </p>
      </div>

      {countdown && (
        <div
          className="inline-flex items-center gap-1.5 mt-3 rounded-full px-2.5 py-1 text-[11px] font-semibold"
          style={{
            color: countdown.overdue || countdown.approaching ? '#FB923C' : 'rgba(255,255,255,0.55)',
            background:
              countdown.overdue || countdown.approaching
                ? 'rgba(249,115,22,0.14)'
                : 'rgba(255,255,255,0.06)',
            border: `1px solid ${
              countdown.overdue || countdown.approaching
                ? 'rgba(249,115,22,0.34)'
                : 'rgba(255,255,255,0.1)'
            }`,
          }}
        >
          <Icon name="clock" size={12} />
          {countdown.text}
        </div>
      )}

      <div className="mt-3" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onMessage(order);
          }}
          disabled={!order.buyerId && !order.sellerId}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: T.blue }}
        >
          <MessageCircle size={14} />
          Message buyer or seller
        </button>
      </div>
    </div>
  );
}

function OrderSkeleton() {
  return (
    <div style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}>
      <div className="flex items-start justify-between">
        <Skeleton style={{ width: 100, height: 10 }} />
        <Skeleton style={{ width: 76, height: 20, borderRadius: 99 }} />
      </div>
      <Skeleton className="mt-4" style={{ width: '65%', height: 14 }} />
      <div className="flex items-end justify-between mt-4">
        <Skeleton style={{ width: 90, height: 18 }} />
        <Skeleton style={{ width: 56, height: 9 }} />
      </div>
    </div>
  );
}

export default function OrdersTab({ data, loading, error, onRefresh, currentStatus, setSelectedOrder }) {
  // eslint-disable-next-line react-hooks/purity -- a clock snapshot is the initial value
  const [now, setNow] = useState(Date.now());
  const [messageTarget, setMessageTarget] = useState(null);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex gap-2 overflow-hidden">
          {STATUS_OPTIONS.slice(0, 5).map((option) => (
            <Skeleton key={option.value} style={{ width: 104, height: 34, borderRadius: 99 }} />
          ))}
        </div>
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <OrderSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="-mx-4 px-4 overflow-x-auto scrollbar-hide md:mx-0 md:px-0">
        <div className="flex gap-2 w-max md:w-auto md:flex-wrap">
          {STATUS_OPTIONS.map((option) => {
            const active = currentStatus === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onRefresh(option.value)}
                className="rounded-full px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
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
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => onRefresh(currentStatus)} />}

      <div className="space-y-3">
        {data.length === 0 ? (
          <EmptyState
            icon="cart"
            title="No orders found"
            description={
              currentStatus === 'all'
                ? 'Orders will appear here as buyers start purchasing accounts.'
                : 'There are no orders with this status right now.'
            }
            actionLabel="Refresh"
            onAction={() => onRefresh(currentStatus)}
          />
        ) : (
          data.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              onClick={setSelectedOrder}
              onMessage={setMessageTarget}
              now={now}
            />
          ))
        )}
      </div>

      {messageTarget && (
        <AdminMessageModal
          theme="dark"
          parties={partiesOfOrder(messageTarget)}
          initialRole="buyer"
          orderId={messageTarget.id}
          orderTitle={messageTarget.listingTitle || ''}
          onClose={() => setMessageTarget(null)}
        />
      )}
    </div>
  );
}
