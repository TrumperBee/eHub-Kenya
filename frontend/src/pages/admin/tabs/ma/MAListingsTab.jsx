import { useState } from 'react';
import { formatKES } from '../../../../utils/formatters';

function ListingCard({ listing, onRemove, onFlag, statusStyles }) {
  const status = listing.status || 'active';

  return (
    <div className="bg-white/5 rounded-xl p-4" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex items-start gap-4">
        {listing.images?.[0] && (
          <img src={listing.images[0]} alt="" className="w-20 h-20 rounded-lg object-cover shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 mb-1">
            <p className="font-semibold truncate pr-2">{listing.title || 'Untitled'}</p>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusStyles[status] || statusStyles.active}`}>
              {status}
            </span>
          </div>
          <p className="text-white/50 text-sm truncate">by {listing.sellerName || 'Unknown'}</p>
          <p className="font-heading text-lg font-bold text-white mt-1">{formatKES(listing.price || 0)}</p>
          <p className="text-white/40 text-[11px] mt-1">Views: {listing.viewCount || 0} • {new Date(listing.createdAt || Date.now()).toLocaleDateString()}</p>
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          {status !== 'removed' && (
            <button onClick={() => onRemove(listing.id)} className="px-2 py-1.5 rounded-lg text-[10px] font-bold bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors">Remove</button>
          )}
          {status !== 'flagged' && (
            <button onClick={() => onFlag(listing.id)} className="px-2 py-1.5 rounded-lg text-[10px] font-bold bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 transition-colors">Flag</button>
          )}
        </div>
      </div>
    </div>
  );
}

function SkeletonListingCard() {
  return (
    <div className="bg-white/5 rounded-xl p-4 animate-pulse" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex items-start gap-4">
        <div className="w-20 h-20 rounded-lg bg-white/10 shrink-0" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-48 bg-white/10 rounded" />
          <div className="h-3 w-32 bg-white/10 rounded" />
          <div className="h-5 w-24 bg-white/10 rounded" />
          <div className="h-3 w-40 bg-white/10 rounded" />
        </div>
        <div className="flex flex-col gap-2">
          <div className="h-8 w-20 bg-white/10 rounded-lg" />
          <div className="h-8 w-20 bg-white/10 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

const statusStyles = {
  active: 'bg-green-500/20 text-green-400',
  pending: 'bg-yellow-500/20 text-yellow-400',
  sold: 'bg-blue-500/20 text-blue-400',
  flagged: 'bg-orange-500/20 text-orange-400',
  removed: 'bg-red-500/20 text-red-400',
};

const statusOptions = [
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'sold', label: 'Sold' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'removed', label: 'Removed' },
];

export default function ListingsTab({ data, loading, onRefresh, currentStatus, currentSearch, onRemove, onFlag }) {
  const [searchQuery, setSearchQuery] = useState(currentSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(currentSearch);

  // Debounce search
  const handleSearchChange = (e) => {
    const value = e.target.value;
    setSearchQuery(value);
    const timer = setTimeout(() => setDebouncedSearch(value), 300);
    return () => clearTimeout(timer);
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2 mb-4">
          {statusOptions.slice(0, 3).map(opt => (
            <div key={opt.value} className="h-10 px-3 bg-white/5 rounded-lg" />
          ))}
        </div>
        <div className="relative mb-4">
          <div className="h-12 w-full bg-white/5 rounded-xl" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonListingCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  // Trigger refresh when debounced search changes
  if (debouncedSearch !== currentSearch) {
    onRefresh(currentStatus, debouncedSearch);
  }

  return (
    <div className="space-y-4">
      {/* Status Filter Chips */}
      <div className="flex flex-wrap gap-2">
        {statusOptions.map((opt) => (
          <button
            key={opt.value}
            onClick={() => onRefresh(opt.value)}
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

      {/* Search */}
      <div className="relative">
        <input
          type="text"
          placeholder="Search listings by title or seller..."
          value={searchQuery}
          onChange={handleSearchChange}
          className="w-full px-4 py-3 pl-10 rounded-xl text-white placeholder-white/40 bg-white/5" style={{ border: '1px solid rgba(255,255,255,0.1)' }}
        />
        <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-white/40" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
      </div>

      {/* Listing Grid */}
      <div className="space-y-3 max-h-[700px] overflow-y-auto">
        {data.length === 0 ? (
          <div className="text-center py-12 text-white/40">
            <p className="font-medium mb-1">No listings found</p>
            <p className="text-sm">{currentSearch ? 'Try adjusting your search' : 'No listings with this status'}</p>
          </div>
        ) : (
          data.map((listing) => (
            <ListingCard
              key={listing.id}
              listing={listing}
              onRemove={onRemove}
              onFlag={onFlag}
              statusStyles={statusStyles}
            />
          ))
        )}
      </div>
    </div>
  );
}