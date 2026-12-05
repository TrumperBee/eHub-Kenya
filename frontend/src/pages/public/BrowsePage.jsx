import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, Loader, X, Search } from 'lucide-react';
import { useListings } from '../../hooks/useListings';
import ListingGrid from '../../components/listings/ListingGrid';
import ListingFilters, { MobileFilterDrawer } from '../../components/listings/ListingFilters';
import ContextHint from '../../components/common/ContextHint';
import { SELLER_TIERS_FILTER } from '../../utils/constants';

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
    setCurrentFilters(filtersFromParams());
  }, [filtersFromParams]);

  const { listings, loading, hasMore, loadMore, error } = useListings(currentFilters);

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
      <div className="section-blue px-4 pt-10 md:pt-[60px] pb-10">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h1 className="text-3xl sm:text-4xl md:text-[48px] font-heading font-extrabold text-white uppercase tracking-wide break-words">BROWSE ACCOUNTS</h1>
          <div className="inline-flex items-center self-start px-4 py-2 rounded-full text-sm font-heading font-bold whitespace-nowrap" style={{ background: '#FFFFFF', color: '#003BFF' }}>
            Showing {listings.length} accounts
          </div>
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
                  <li><strong>Choose</strong> an account that fits your game.</li>
                  <li><strong>Pay</strong> securely with M-Pesa, card, or bank.</li>
                  <li><strong>Confirm</strong> delivery once you can log in.</li>
                </ol>
              </ContextHint>

              {error && (
                <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
                  {error}
                </div>
              )}

              <ListingGrid
                listings={listings}
                loading={loading}
                emptyMessage="No accounts match your search. Try adjusting your filters."
                onClearFilters={clearFilters}
              />

              {hasMore && !loading && (
                <div className="flex justify-center mt-8">
                  <button onClick={loadMore} className="btn-blue flex items-center gap-2">
                    <Loader size={16} />
                    Load More
                  </button>
                </div>
              )}

              {loading && hasMore && (
                <div className="flex justify-center mt-8">
                  <div className="w-8 h-8 border-3 border-transparent border-t-konami-blue rounded-full animate-spin" style={{ borderRightColor: '#003BFF' }} />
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