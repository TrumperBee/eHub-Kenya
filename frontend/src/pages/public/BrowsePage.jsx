import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, Loader, RefreshCw, X, Search } from 'lucide-react';
import { useListings } from '../../hooks/useListings';
import ListingGrid from '../../components/listings/ListingGrid';
import ListingFilters, { MobileFilterDrawer } from '../../components/listings/ListingFilters';
import ContextHint from '../../components/common/ContextHint';
import Seo from '../../components/common/Seo';
import { SELLER_TIERS_FILTER } from '../../utils/constants';

const PAGE_TITLE = 'Browse eFootball Accounts in Kenya | eHub Market';
const PAGE_DESCRIPTION =
  'Browse eFootball accounts listed by approved sellers in Kenya. Pay with M-Pesa. Your payment is held in escrow until you confirm the account is yours.';
const INTRO_TEXT =
  'Browse eFootball accounts listed by approved sellers in Kenya. Pay with M-Pesa. Your payment is held in escrow until you confirm the account is yours.';

export default function BrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const filtersFromParams = useCallback(() => {
    const tier = searchParams.get('tier');
    const sellerTier = searchParams.get('sellerTier');
    return {
      searchQuery: searchParams.get('q') || '',
      tier: tier ? tier.split(',') : [],
      sellerTier: sellerTier ? sellerTier.split(',') : [],
      platform: searchParams.get('platform') || 'all',
      minPrice: searchParams.get('minPrice') || '',
      maxPrice: searchParams.get('maxPrice') || '',
      sortBy: searchParams.get('sort') || 'newest',
    };
  }, [searchParams]);

  const [currentFilters, setCurrentFilters] = useState(filtersFromParams);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep filter controls in sync with the URL query string
    setCurrentFilters(filtersFromParams());
  }, [filtersFromParams]);

  const {
    listings,
    status,
    hasMore,
    loadingMore,
    loadMoreError,
    loadMore,
    refetch,
  } = useListings(currentFilters);

  const isLoading = status === 'loading';
  const isSuccess = status === 'success';
  const isError = status === 'error';

  const handleFiltersChange = (newFilters) => {
    const params = {};
    if (newFilters.searchQuery) params.q = newFilters.searchQuery;
    if (newFilters.tier?.length) params.tier = newFilters.tier.join(',');
    if (newFilters.sellerTier?.length) params.sellerTier = newFilters.sellerTier.join(',');
    if (newFilters.platform && newFilters.platform !== 'all') params.platform = newFilters.platform;
    if (newFilters.minPrice) params.minPrice = newFilters.minPrice;
    if (newFilters.maxPrice) params.maxPrice = newFilters.maxPrice;
    if (newFilters.sortBy && newFilters.sortBy !== 'newest') params.sort = newFilters.sortBy;
    setSearchParams(params, { replace: true });
    setCurrentFilters(newFilters);
  };

  const clearFilters = () => {
    setSearchParams({}, { replace: true });
    setCurrentFilters({ searchQuery: '', tier: [], sellerTier: [], platform: 'all', minPrice: '', maxPrice: '', sortBy: 'newest' });
  };

  const clearSingleFilter = (filterName) => {
    const newFilters = { ...currentFilters, [filterName]: Array.isArray(currentFilters[filterName]) ? [] : '' };
    handleFiltersChange(newFilters);
  };

  // Build active filter chips
  const activeChips = [];
  if (currentFilters.searchQuery) {
    activeChips.push({ label: `Search: "${currentFilters.searchQuery}"`, onRemove: () => clearSingleFilter('searchQuery') });
  }
  if (currentFilters.tier?.length) {
    currentFilters.tier.forEach(t => {
      activeChips.push({ label: `Tier: ${t}`, onRemove: () => {
        const newTiers = currentFilters.tier.filter(x => x !== t);
        handleFiltersChange({ ...currentFilters, tier: newTiers });
      }});
    });
  }
  if (currentFilters.sellerTier?.length) {
    currentFilters.sellerTier.forEach(st => {
      const tierInfo = SELLER_TIERS_FILTER.find(x => x.value === st);
      activeChips.push({ label: `Seller: ${tierInfo?.label || st}`, onRemove: () => {
        const newTiers = currentFilters.sellerTier.filter(x => x !== st);
        handleFiltersChange({ ...currentFilters, sellerTier: newTiers });
      }});
    });
  }
  if (currentFilters.platform && currentFilters.platform !== 'all') {
    const platformLabels = { android: 'Android', ios: 'iOS', both: 'Both' };
    activeChips.push({ label: `Platform: ${platformLabels[currentFilters.platform]}`, onRemove: () => handleFiltersChange({ ...currentFilters, platform: 'all' }) });
  }
  if (currentFilters.minPrice) {
    activeChips.push({ label: `Min: KES ${Number(currentFilters.minPrice).toLocaleString()}`, onRemove: () => handleFiltersChange({ ...currentFilters, minPrice: '' }) });
  }
  if (currentFilters.maxPrice) {
    activeChips.push({ label: `Max: KES ${Number(currentFilters.maxPrice).toLocaleString()}`, onRemove: () => handleFiltersChange({ ...currentFilters, maxPrice: '' }) });
  }
  if (currentFilters.sortBy && currentFilters.sortBy !== 'newest') {
    const sortLabels = { price_asc: 'Price: Low to High', price_desc: 'Price: High to Low', views: 'Most Viewed', most_reviewed: 'Most Reviewed' };
    activeChips.push({ label: `Sort: ${sortLabels[currentFilters.sortBy]}`, onRemove: () => handleFiltersChange({ ...currentFilters, sortBy: 'newest' }) });
  }

  const hasActiveFilters = activeChips.length > 0;

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen" style={{ background: '#F5F5F5' }}>
      <Seo title={PAGE_TITLE} description={PAGE_DESCRIPTION} path="/browse" />

      <div className="section-blue px-4 pt-10 md:pt-[60px] pb-10">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-3xl sm:text-4xl md:text-[46px] font-heading font-extrabold text-white uppercase tracking-wide break-words">
              Browse eFootball Accounts in Kenya
            </h1>
            <p className="mt-3 max-w-2xl text-sm md:text-base leading-relaxed" style={{ color: 'rgba(255,255,255,0.82)' }}>
              {INTRO_TEXT}
            </p>
          </div>
          {isSuccess && (
            <div
              className="inline-flex items-center self-start md:self-auto px-4 py-2 rounded-full text-sm font-heading font-bold whitespace-nowrap"
              style={{ background: '#FFFFFF', color: '#003BFF' }}
            >
              Showing {listings.length} account{listings.length === 1 ? '' : 's'}
            </div>
          )}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 -mt-10 relative z-10">
        {/* Search Bar & Active Filter Chips */}
        <div className="flex-1 min-w-0 mb-6">
          {/* Search Bar */}
          <div className="relative mb-4">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2" style={{ color: '#6B7280' }} />
            <input
              type="text"
              placeholder="Search by account name, seller, or eFootball ID..."
              value={currentFilters.searchQuery}
              onChange={(e) => handleFiltersChange({ ...currentFilters, searchQuery: e.target.value })}
              className="input-field pl-12 pr-4 py-3 text-base"
            />
          </div>

          {/* Active Filter Chips */}
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <span className="text-xs font-medium text-konami-text-muted mr-2">Active filters:</span>
              {activeChips.map((chip, idx) => (
                <span key={idx} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-konami-blue/30 text-konami-blue">
                  {chip.label}
                  <button onClick={chip.onRemove} className="ml-1 hover:text-konami-red transition-colors" aria-label="Remove filter">
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button onClick={clearFilters} className="text-xs font-medium text-center px-3 py-1.5 rounded-full" style={{ color: '#003BFF' }}>
                Clear all
              </button>
            </div>
          )}

          <div className="flex gap-6">
            <div className="hidden md:block w-[280px] shrink-0">
              <div className="sticky top-20 bg-white rounded-2xl shadow-card border border-konami-mid-gray p-5">
                <ListingFilters
                  filters={currentFilters}
                  onFiltersChange={handleFiltersChange}
                />
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <button
                  onClick={() => setDrawerOpen(true)}
                  className="md:hidden btn-blue flex items-center gap-2 text-sm !py-3"
                >
                  <SlidersHorizontal size={16} />
                  Filters
                </button>
              </div>

              <ContextHint className="mb-4" title="How buying works">
                <ol className="list-decimal list-inside space-y-0.5">
                  <li><strong>Choose</strong> an account from an approved seller.</li>
                  <li><strong>Pay</strong> by M-Pesa. eHub holds the payment in escrow.</li>
                  <li><strong>Confirm</strong> the account within 30 minutes of handover, then the seller is paid.</li>
                </ol>
              </ContextHint>

              {isError && (
                <div
                  className="rounded-2xl px-5 py-8 text-center bg-white"
                  style={{ border: '1px solid #FECACA' }}
                  role="alert"
                >
                  <p className="font-heading text-lg font-extrabold" style={{ color: '#B91C1C' }}>
                    Could not load accounts
                  </p>
                  <p className="text-sm mt-1.5" style={{ color: '#6B7280' }}>
                    The marketplace listings could not be fetched right now. Check your connection and try again.
                  </p>
                  <button
                    type="button"
                    onClick={refetch}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90"
                    style={{ background: '#003BFF' }}
                  >
                    <RefreshCw size={15} /> Retry
                  </button>
                </div>
              )}

              {isLoading && (
                <ListingGrid
                  listings={[]}
                  loading
                  emptyMessage="No accounts found"
                />
              )}

              {isSuccess && (
                <ListingGrid
                  listings={listings}
                  loading={false}
                  emptyMessage={
                    hasActiveFilters
                      ? 'No accounts match your search. Try adjusting your filters.'
                      : 'No accounts listed yet.'
                  }
                  onClearFilters={hasActiveFilters ? clearFilters : undefined}
                />
              )}

              {loadMoreError && (
                <div className="mt-4 rounded-xl bg-white px-4 py-3 text-sm" style={{ border: '1px solid #FECACA', color: '#B91C1C' }}>
                  Could not load more accounts.{' '}
                  <button type="button" onClick={loadMore} className="font-bold underline">
                    Try again
                  </button>
                </div>
              )}

              {isSuccess && hasMore && (
                <div className="flex justify-center mt-8">
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="btn-blue flex items-center gap-2 disabled:opacity-60"
                  >
                    {loadingMore ? (
                      <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Loader size={16} />
                    )}
                    {loadingMore ? 'Loading...' : 'Load More'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <MobileFilterDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        filters={currentFilters}
        onFiltersChange={handleFiltersChange}
      />
    </div>
  );
}
