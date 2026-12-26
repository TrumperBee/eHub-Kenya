import { useEffect, useRef, useState } from 'react';
import { formatKES } from '../../../../utils/formatters';
import { accountLinkTypeLabel } from '../../../../utils/handover';
import {
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  StatusBadge,
  T,
  TierBadge,
  formatDate,
} from '../../components/MAUI';

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'sold', label: 'Sold' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'removed', label: 'Removed' },
];

function IconAction({ icon, label, color, onClick }) {
  const [showTip, setShowTip] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const start = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShowTip(true), 450);
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    setShowTip(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        onPointerDown={start}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        aria-label={label}
        title={label}
        className="flex items-center justify-center rounded-lg transition-colors"
        style={{
          width: 36,
          height: 36,
          background: `${color}18`,
          border: `1px solid ${color}55`,
          color,
        }}
      >
        <Icon name={icon} size={16} />
      </button>
      {showTip && (
        <span
          className="absolute right-0 top-full mt-1.5 z-10 whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-semibold pointer-events-none"
          style={{ background: '#000B2E', border: `1px solid ${T.border}`, color: '#FFFFFF' }}
        >
          {label}
        </span>
      )}
    </div>
  );
}

function ListingCard({ listing, onRemove, onFlag }) {
  const status = listing.status || 'active';

  return (
    <article
      className="ma-fade"
      style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}
    >
      <div className="flex items-start gap-3">
        {listing.images?.[0] ? (
          <img
            src={listing.images[0]}
            alt=""
            className="rounded-lg object-cover shrink-0"
            style={{ width: 52, height: 52, border: `1px solid ${T.border}` }}
          />
        ) : (
          <div
            className="rounded-lg flex items-center justify-center shrink-0"
            style={{ width: 52, height: 52, background: 'rgba(0,59,255,0.15)', color: '#8FB0FF' }}
          >
            <Icon name="package" size={20} />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3">
            <p className="font-bold text-white leading-snug ma-line-clamp-2 min-w-0">{listing.title || 'Untitled listing'}</p>
            <p className="font-bold shrink-0" style={{ color: T.yellow }}>{formatKES(listing.price || 0)}</p>
          </div>

          <div className="flex items-center gap-2 mt-1.5 min-w-0">
            <span className="text-xs truncate" style={{ color: '#8FB0FF' }}>
              {listing.sellerUsername || listing.sellerName || 'Unknown seller'}
            </span>
            <TierBadge tier={listing.sellerTier || listing.tier || 'standard'} />
          </div>

          <div className="flex items-center gap-2 flex-wrap mt-2">
            <StatusBadge status={status} />
            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: T.muted }}>
              <Icon name="eye" size={12} />
              {Number(listing.viewCount || 0).toLocaleString()} views
            </span>
            <span className="text-[11px]" style={{ color: T.muted }}>{formatDate(listing.createdAt)}</span>
          </div>

          <p className="mt-2 text-[11px] break-words" style={{ color: T.muted }}>
            How is this account linked:{' '}
            <span style={{ color: 'rgba(255,255,255,0.78)' }}>
              {listing.accountLinkTypeLabel || accountLinkTypeLabel(listing.accountLinkType) || 'Not recorded'}
            </span>
            {listing.linkedElsewhere
              ? listing.unlinkAcknowledged
                ? ' - unlink promised'
                : ' - unlink not confirmed'
              : ''}
          </p>
        </div>

        <div className="flex flex-col gap-1.5 shrink-0">
          {status !== 'flagged' && (
            <IconAction icon="flag" label="Flag listing" color={T.orange} onClick={() => onFlag(listing.id)} />
          )}
          {status !== 'removed' && (
            <IconAction icon="trash" label="Remove listing" color="#F87171" onClick={() => onRemove(listing.id)} />
          )}
        </div>
      </div>
    </article>
  );
}

function ListingSkeleton() {
  return (
    <div style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 16 }}>
      <div className="flex items-start gap-3">
        <Skeleton style={{ width: 52, height: 52, borderRadius: 8 }} />
        <div className="flex-1 space-y-2">
          <div className="flex justify-between gap-3">
            <Skeleton style={{ width: '55%', height: 13 }} />
            <Skeleton style={{ width: 70, height: 13 }} />
          </div>
          <Skeleton style={{ width: 130, height: 9 }} />
          <div className="flex gap-2">
            <Skeleton style={{ width: 58, height: 18, borderRadius: 99 }} />
            <Skeleton style={{ width: 90, height: 9 }} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Skeleton style={{ width: 36, height: 36, borderRadius: 8 }} />
          <Skeleton style={{ width: 36, height: 36, borderRadius: 8 }} />
        </div>
      </div>
    </div>
  );
}

export default function ListingsTab({
  data,
  loading,
  error,
  onRefresh,
  currentStatus,
  currentSearch,
  onRemove,
  onFlag,
}) {
  const [searchQuery, setSearchQuery] = useState(currentSearch || '');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the input in sync with back/forward navigation
    setSearchQuery(currentSearch || '');
  }, [currentSearch]);

  useEffect(() => {
    if (searchQuery === (currentSearch || '')) return undefined;
    const timer = setTimeout(() => {
      onRefresh(currentStatus, searchQuery);
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex gap-2 overflow-hidden">
          {STATUS_OPTIONS.slice(0, 4).map((option) => (
            <Skeleton key={option.value} style={{ width: 90, height: 34, borderRadius: 99 }} />
          ))}
        </div>
        <Skeleton style={{ height: 42, borderRadius: 8 }} />
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <ListingSkeleton key={i} />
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
                onClick={() => onRefresh(option.value, searchQuery)}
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

      {error && <ErrorState message={error} onRetry={() => onRefresh(currentStatus, searchQuery)} />}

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
          placeholder="Search listings by title or seller"
          className="w-full rounded-lg pl-9 pr-9 py-2.5 text-sm text-white placeholder-white/30 outline-none focus:ring-1"
          style={{ background: T.card, border: `1px solid ${T.border}`, '--tw-ring-color': T.blue }}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded"
            style={{ color: T.muted }}
            aria-label="Clear search"
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </div>

      <div className="space-y-3">
        {data.length === 0 ? (
          <EmptyState
            icon="package"
            title="No listings found"
            description={
              searchQuery
                ? 'No listing matches your search. Try a different title or seller name.'
                : 'There are no listings with this status right now.'
            }
            actionLabel="Refresh"
            onAction={() => onRefresh(currentStatus, searchQuery)}
          />
        ) : (
          data.map((listing) => (
            <ListingCard key={listing.id} listing={listing} onRemove={onRemove} onFlag={onFlag} />
          ))
        )}
      </div>
    </div>
  );
}
