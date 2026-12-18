import TableSkeleton from '../../components/admin/TableSkeleton';
import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/admin/AdminLayout';
import { ORDER_STATUS } from '../../utils/constants';
import { formatKES, formatDate } from '../../utils/formatters';
import { ChevronDown, ChevronUp, CheckCircle, MessageCircle, RotateCcw, X } from 'lucide-react';
import { resolveOrder } from '../../services/paymentService';
import { getAdminOrders } from '../../services/adminDataService';
import AdminMessageModal from './components/AdminMessageModal';
import {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  accountLinkTypeLabel,
  disputeReasonLabel,
  stageTimestampMs,
  toMillis,
} from '../../utils/handover';

const formatStageTime = (value) => {
  const ms = toMillis(value);
  if (ms == null) return '';
  return new Intl.DateTimeFormat('en-KE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
};

const DEFAULT_FILTERS = [{ value: 'all', label: 'All' }];

// Statuses the super admin can resolve from the Orders table. Canonical values
// only — legacy aliases are normalised by the shared backend service.
const RELEASABLE_STATUSES = [
  'disputed',
  'awaiting_seller_delivery',
  'credentials_submitted',
];

const buyerNameOf = (order) =>
  order.buyerName || order.buyerDisplayName || order.buyerUsername || '-';
const sellerNameOf = (order) =>
  order.sellerName || order.sellerDisplayName || order.sellerUsername || '-';

const partiesOfOrder = (order) =>
  [
    {
      role: 'buyer',
      uid: order.buyerId,
      name: buyerNameOf(order),
      username: order.buyerUsername,
      email: order.buyerEmail,
    },
    {
      role: 'seller',
      uid: order.sellerId,
      name: sellerNameOf(order),
      username: order.sellerUsername,
      email: order.sellerEmail,
    },
  ].filter((party) => party.uid);

export default function AdminOrdersPage({ embedded = false }) {
  const [orders, setOrders] = useState([]);
  const [statusOptions, setStatusOptions] = useState(DEFAULT_FILTERS);
  const [statusCounts, setStatusCounts] = useState({});
  const [allOrders, setAllOrders] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [messageTarget, setMessageTarget] = useState(null);
  const [acting, setActing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- filter data fetch
    setLoading(true);
    setError('');
    getAdminOrders(filter === 'all' ? {} : { status: filter })
      .then((data) => {
        if (!active) return;
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setAllOrders(Number.isFinite(Number(data.allOrders)) ? Number(data.allOrders) : 0);
        setStatusCounts(data.statusCounts || {});
        setStatusOptions([
          { value: 'all', label: 'All' },
          ...(Array.isArray(data.statusOptions) ? data.statusOptions : []).map((option) => ({
            value: option.value,
            label: option.label,
          })),
        ]);
      })
      .catch((err) => {
        console.error('Admin orders load error:', err);
        if (active) {
          setError(err?.response?.data?.error || 'Could not load orders from the server.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, reloadTick]);

  const reload = () => setReloadTick((tick) => tick + 1);

  const handleReleaseEscrow = async (order) => {
    setActing(true);
    try {
      // Server-side: writes order/listing/chat, updates stats + notifications,
      // and sends the order-completed emails. Manual payout stays with admin.
      await resolveOrder(order.id, 'release');
      toast.success('Escrow released. Order completed.');
      reload();
    } catch {
      toast.error('Failed to release escrow');
    } finally {
      setActing(false);
      setPendingAction(null);
    }
  };

  const handleRefund = async (order) => {
    setActing(true);
    try {
      await resolveOrder(order.id, 'refund');
      toast.success('Order marked refunded. Complete the refund in the ZetuPay dashboard.');
      reload();
    } catch {
      toast.error('Failed to refund order');
    } finally {
      setActing(false);
      setPendingAction(null);
    }
  };

  const countFor = (status) => {
    if (status === 'all') {
      return Number.isFinite(Number(statusCounts.all)) ? Number(statusCounts.all) : allOrders;
    }
    return Number(statusCounts[status]) || 0;
  };

  const content = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-heading text-lg font-bold text-konami-text">All Orders</h2>
          <p className="text-xs text-konami-text-muted mt-0.5">
            {allOrders} orders · escrow actions are final and notify both parties.
          </p>
        </div>
        <div className="flex gap-1 bg-konami-light-gray rounded-lg p-1 flex-wrap">
          {statusOptions.map((item) => {
            const count = countFor(item.value);
            const isDisputedChip = item.value === 'disputed';
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => setFilter(item.value)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  active
                    ? isDisputedChip
                      ? 'bg-red-600 text-white shadow-sm'
                      : 'bg-white text-konami-blue shadow-sm'
                    : isDisputedChip && count > 0
                      ? 'text-red-600 hover:bg-red-50'
                      : 'text-konami-text-muted hover:text-konami-text'
                }`}
              >
                {item.label}{count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={reload} className="text-xs font-bold uppercase tracking-wide underline">
            Try again
          </button>
        </div>
      ) : loading ? (
        <TableSkeleton />
      ) : orders.length === 0 ? (
        <p className="text-konami-text-muted text-sm">
          {allOrders === 0 ? 'No orders yet.' : 'No orders match this filter.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-full">
            <thead>
              <tr className="border-b border-konami-mid-gray text-left">
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Order ID</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Buyer</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Seller</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Listing</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Amount</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Payment Ref</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Channel</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Status</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Escrow</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Date</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-konami-mid-gray">
              {orders.map((order) => {
                const cfg = ORDER_STATUS[order.status] || {};
                const isExpanded = expanded === order.id;
                const isDisputed = order.status === 'disputed';
                const canRelease = RELEASABLE_STATUSES.includes(order.status);
                const statusText = order.statusLabel || cfg.label || order.status || 'Unknown';
                return (
                  <React.Fragment key={order.id}>
                    <tr
                      className={`transition-colors ${
                        isDisputed
                          ? 'bg-red-50 hover:bg-red-100/70 border-l-4 border-l-konami-red'
                          : 'hover:bg-konami-light-gray'
                      }`}
                    >
                      <td className={`py-3 text-sm font-mono ${isDisputed ? 'pl-2 text-konami-red font-semibold' : 'text-konami-text-dim'}`}>
                        {order.shortId || String(order.id || '').slice(0, 8).toUpperCase()}
                      </td>
                      <td className="py-3 text-sm text-konami-text">{buyerNameOf(order)}</td>
                      <td className="py-3 text-sm text-konami-text">{sellerNameOf(order)}</td>
                      <td className="py-3 text-sm text-konami-text-dim max-w-[150px] truncate">{order.listingTitle || '-'}</td>
                      <td className="py-3 text-sm font-semibold text-konami-text">{formatKES(order.amount)}</td>
                      <td className="py-3 text-sm font-mono text-konami-text-dim">{order.paymentReference || '-'}</td>
                      <td className="py-3 text-sm text-konami-text-dim capitalize">{order.paymentChannel ? order.paymentChannel.replace('_', ' ') : '-'}</td>
                      <td className="py-3">
                        <span className={`text-xs font-semibold ${isDisputed ? 'text-konami-red' : cfg.color || 'text-konami-text-dim'}`}>
                          {statusText}
                        </span>
                      </td>
                      <td className="py-3 text-sm text-konami-text-dim">{order.escrowStatus || '-'}</td>
                      <td className="py-3 text-sm text-konami-text-dim">{formatDate(order.createdAt)}</td>
                      <td className="py-3">
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => setExpanded(isExpanded ? null : order.id)}
                            className="px-2 py-1 text-xs bg-konami-light-gray text-konami-text-dim rounded-lg border border-konami-mid-gray hover:text-konami-text transition-colors"
                          >
                            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMessageTarget(order)}
                            disabled={!order.buyerId && !order.sellerId}
                            title="Message the buyer or seller as eHub Market Support"
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-white rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                            style={{ background: '#003BFF' }}
                          >
                            <MessageCircle size={13} />
                            Message
                          </button>
                          {canRelease && (
                            <button
                              type="button"
                              onClick={() => setPendingAction({ order, type: 'release' })}
                              className="px-2 py-1 text-xs bg-green-600/20 text-green-500 rounded-lg border border-green-400/30 hover:bg-green-600/30 transition-colors"
                            >
                              Release
                            </button>
                          )}
                          {isDisputed && (
                            <button
                              type="button"
                              onClick={() => setPendingAction({ order, type: 'refund' })}
                              className="px-2 py-1 text-xs bg-red-600/20 text-red-500 rounded-lg border border-red-400/30 hover:bg-red-600/30 transition-colors"
                            >
                              Refund
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (() => {
                      const stageMap =
                        order.handoverStages && typeof order.handoverStages === 'object'
                          ? order.handoverStages
                          : {};
                      const linkLabel =
                        order.accountLinkTypeLabel ||
                        accountLinkTypeLabel(order.accountLinkType || order.listingAccountLinkType);
                      const evidence = Array.isArray(order.disputeEvidence) ? order.disputeEvidence : [];
                      const replies = Array.isArray(order.disputeReplies) ? order.disputeReplies : [];
                      const reason = order.disputeReasonLabel
                        || (order.disputeReason ? disputeReasonLabel(order.disputeReason) : '');
                      return (
                        <tr key={`${order.id}-expanded`}>
                          <td colSpan={11} className="px-4 py-4 bg-gray-50">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs text-konami-text-dim">
                              <div className="space-y-1">
                                <p className="font-heading text-[11px] font-bold uppercase tracking-wide text-konami-text-muted mb-1.5">
                                  Payment
                                </p>
                                <p><span className="text-konami-text-muted">Payment Reference:</span> {order.paymentReference || order.zetupayReference || '-'}</p>
                                <p><span className="text-konami-text-muted">Payment Provider:</span> {order.paymentProvider || 'zetupay'}</p>
                                <p><span className="text-konami-text-muted">Payment Status:</span> {order.paymentStatus || '-'}</p>
                                <p><span className="text-konami-text-muted">ZetuPay Tx ID:</span> {order.paymentTransactionId || order.zetupayTransactionId || '-'}</p>
                                <p><span className="text-konami-text-muted">Contact Phone:</span> {order.paymentPhone || '-'}</p>
                                <p>
                                  <span className="text-konami-text-muted">Account link:</span>{' '}
                                  {linkLabel || 'Not recorded'}
                                  {order.linkedElsewhere
                                    ? order.unlinkAcknowledged
                                      ? ' - seller promised to unlink before handover'
                                      : ' - no unlink promise recorded'
                                    : ''}
                                </p>
                                {order.verificationDeadline && (
                                  <p>
                                    <span className="text-konami-text-muted">Checking window ends:</span>{' '}
                                    {formatStageTime(order.verificationDeadline)}
                                  </p>
                                )}
                                {isDisputed && order.paymentReference && (
                                  <p className="mt-2 p-2 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-800">
                                    Refunds are done manually in ZetuPay: search reference <span className="font-mono">&quot;{order.paymentReference || order.zetupayReference}&quot;</span>, issue the refund, then mark the order Refunded.
                                  </p>
                                )}
                              </div>

                              <div>
                                <p className="font-heading text-[11px] font-bold uppercase tracking-wide text-konami-text-muted mb-1.5">
                                  Handover stages
                                </p>
                                <div className="space-y-1.5">
                                  {HANDOVER_STAGES.map((stage) => {
                                    const entry = stageMap[stage] && typeof stageMap[stage] === 'object' ? stageMap[stage] : {};
                                    const ms = stageTimestampMs(order, stage);
                                    const roleLabel = entry.role === 'seller' ? 'Seller' : entry.role === 'buyer' ? 'Buyer' : '';
                                    const actor = entry.name && roleLabel ? `${entry.name} (${roleLabel})` : entry.name || roleLabel;
                                    const optional = stage === 'buyer_logged_in' || stage === 'buyer_changed_credentials';
                                    return (
                                      <div key={stage} className="flex items-start gap-2">
                                        <span
                                          className={`mt-1 w-2 h-2 rounded-full shrink-0 ${ms != null ? 'bg-konami-blue' : 'bg-gray-300'}`}
                                          aria-hidden="true"
                                        />
                                        <div className="min-w-0">
                                          <span className={ms != null ? 'font-semibold text-konami-text' : 'text-konami-text-muted'}>
                                            {HANDOVER_STAGE_LABELS[stage]}
                                            {optional ? ' (optional)' : ''}
                                          </span>
                                          <span className="text-konami-text-muted">
                                            {ms != null
                                              ? ` - ${formatStageTime(ms)}${actor ? ` - ${actor}` : ''}`
                                              : ' - not reached'}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            {(reason || order.disputeDetails || evidence.length > 0 || replies.length > 0) && (
                              <div className="mt-4 rounded-xl bg-red-50 border border-red-200 p-3 space-y-2 text-xs">
                                <p className="font-heading text-[11px] font-bold uppercase tracking-wide text-red-700">
                                  Buyer report
                                </p>
                                {reason && <p className="text-sm font-semibold text-konami-text">{reason}</p>}
                                {order.disputeDetails && (
                                  <p className="text-konami-text-dim whitespace-pre-wrap break-words">{order.disputeDetails}</p>
                                )}
                                {evidence.length > 0 && (
                                  <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wide text-konami-text-muted mb-1">
                                      Buyer screenshots ({evidence.length})
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      {evidence.map((url, index) => (
                                        <a
                                          key={url}
                                          href={url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="block w-16 h-16 rounded-lg overflow-hidden border border-gray-200 bg-white"
                                          aria-label={`Open buyer evidence screenshot ${index + 1}`}
                                        >
                                          <img src={url} alt={`Buyer evidence ${index + 1}`} loading="lazy" className="w-full h-full object-cover" />
                                        </a>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                {replies.length > 0 && (
                                  <div className="space-y-1.5">
                                    <p className="text-[10px] font-bold uppercase tracking-wide text-konami-text-muted">
                                      Seller replies ({replies.length})
                                    </p>
                                    {replies.map((reply, index) => (
                                      <div key={reply.id || index} className="rounded-lg bg-white border border-gray-200 px-3 py-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <p className="text-[11px] font-bold text-konami-text">{reply.name || 'Seller'}</p>
                                          <p className="text-[10px] text-konami-text-muted">{formatStageTime(reply.at)}</p>
                                        </div>
                                        <p className="text-xs mt-0.5 text-konami-text-dim whitespace-pre-wrap break-words">{reply.message}</p>
                                        {Array.isArray(reply.evidence) && reply.evidence.length > 0 && (
                                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                                            {reply.evidence.map((url, evidenceIndex) => (
                                              <a
                                                key={url}
                                                href={url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="block w-14 h-14 rounded-lg overflow-hidden border border-gray-200"
                                                aria-label={`Open seller reply screenshot ${evidenceIndex + 1}`}
                                              >
                                                <img src={url} alt={`Seller reply screenshot ${evidenceIndex + 1}`} loading="lazy" className="w-full h-full object-cover" />
                                              </a>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })()}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pendingAction && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => !acting && setPendingAction(null)}>
          <div className="bg-white border border-gray-200 rounded-2xl p-6 max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: pendingAction.type === 'refund' ? '#FEE2E2' : '#DCFCE7', color: pendingAction.type === 'refund' ? '#DC2626' : '#16A34A' }}>
                  {pendingAction.type === 'refund' ? <RotateCcw size={20} /> : <CheckCircle size={20} />}
                </div>
                <div>
                  <h3 className="font-heading text-lg font-bold text-konami-text">
                    {pendingAction.type === 'refund' ? 'Refund Buyer' : 'Release to Seller'}
                  </h3>
                  <p className="text-xs text-konami-text-muted">{formatKES(pendingAction.order.amount)} — {pendingAction.order.listingTitle || 'Untitled'}</p>
                </div>
              </div>
              <button type="button" onClick={() => !acting && setPendingAction(null)} disabled={acting} className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-konami-text-muted hover:text-konami-text" aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div className={`p-4 rounded-xl mb-4 ${pendingAction.order.status === 'disputed' ? 'bg-red-50 border border-konami-red/20' : ''}`}>
              <p className="text-sm text-konami-text-dim leading-relaxed">
                {pendingAction.type === 'refund'
                  ? `Mark order as refunded and send ${formatKES(pendingAction.order.amount)} back to the buyer. The listing will be re-listed as active.`
                  : `Mark order as completed and release the escrowed ${formatKES(pendingAction.order.amount)} to the seller. This increments the seller's sales count.`}
              </p>
              {pendingAction.order.status === 'disputed' && (
                <p className="mt-2 text-sm font-semibold" style={{ color: '#C8102E' }}>
                  {pendingAction.type === 'refund' ? 'Resolve the dispute in favour of the buyer.' : 'Resolve the dispute in favour of the seller.'}
                </p>
              )}
              {pendingAction.order.paymentReference && (
                <p className="mt-2 text-xs text-konami-text-muted">
                  Complete the {pendingAction.type === 'refund' ? 'refund' : 'payout'} manually: ZetuPay dashboard → search reference{' '}
                  <span className="font-mono">&quot;{pendingAction.order.paymentReference}&quot;</span>
                </p>
              )}
            </div>

            <div className="flex gap-3">
              <button type="button" onClick={() => setPendingAction(null)} disabled={acting} className="flex-1 py-2.5 rounded-lg text-sm font-semibold border transition-colors" style={{ borderColor: '#D1D5DB', color: '#374151' }}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => pendingAction.type === 'refund' ? handleRefund(pendingAction.order) : handleReleaseEscrow(pendingAction.order)}
                disabled={acting}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-white transition-colors"
                style={{ background: pendingAction.type === 'refund' ? '#DC2626' : '#16A34A' }}
              >
                {acting ? 'Applying...' : 'Confirm'}
              </button>
            </div>
            <p className="text-[11px] text-konami-text-muted mt-3">
              {pendingAction.order.status === 'disputed'
                ? 'This closes the dispute, records the resolution, and notifies both parties.'
                : 'This will also post a message to the order chat.'}
            </p>
          </div>
        </div>
      )}

      {messageTarget && (
        <AdminMessageModal
          theme="light"
          parties={partiesOfOrder(messageTarget)}
          initialRole="buyer"
          orderId={messageTarget.id}
          orderTitle={messageTarget.listingTitle || ''}
          onClose={() => setMessageTarget(null)}
        />
      )}
    </>
  );

  return embedded ? content : <AdminLayout>{content}</AdminLayout>;
}
