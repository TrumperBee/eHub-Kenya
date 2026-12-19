import { useState, useEffect, useCallback, useRef } from 'react';
import { getActiveListings, getListingById, getSellerListings, getFeaturedListings } from '../services/listingsService';

/**
 * Public browse listings.
 *
 * Uses a one-time getDocs query (never onSnapshot) so search engine crawlers
 * that abort long-lived Firestore listen streams still receive the rendered
 * listings grid. The load state is explicit: 'loading' | 'success' | 'error'.
 */
export function useListings(filters = {}) {
  const [listings, setListings] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(null);
  const lastDocRef = useRef(null);
  const requestIdRef = useRef(0);
  const filterKey = JSON.stringify(filters);

  const fetchListings = useCallback(async (append = false) => {
    const requestId = ++requestIdRef.current;

    if (append) {
      setLoadingMore(true);
      setLoadMoreError(null);
    } else {
      lastDocRef.current = null;
      setListings([]);
      setStatus('loading');
      setError(null);
      setHasMore(false);
      setLoadingMore(false);
      setLoadMoreError(null);
    }

    try {
      const result = await getActiveListings({
        ...filters,
        lastDoc: append ? lastDocRef.current : undefined,
      });
      if (requestId !== requestIdRef.current) return;

      lastDocRef.current = result.lastVisible;
      setListings((prev) => (append ? [...prev, ...result.listings] : result.listings));
      setHasMore(result.hasMore);
      setStatus('success');
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      const message = err?.message || 'Could not load accounts';
      if (append) {
        setLoadMoreError(message);
      } else {
        setListings([]);
        setStatus('error');
        setError(message);
        setHasMore(false);
      }
    } finally {
      if (requestId === requestIdRef.current) setLoadingMore(false);
    }
    // filterKey captures the serialised filters; `filters` itself is a new
    // object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetchListings resets then awaits the one-time query
    fetchListings(false);
    return () => {
      requestIdRef.current += 1;
    };
  }, [fetchListings]);

  const loadMore = () => {
    if (status === 'success' && !loadingMore && hasMore) {
      fetchListings(true);
    }
  };

  const refetch = () => fetchListings(false);

  return {
    listings,
    status,
    loading: status === 'loading',
    error: status === 'error' ? error : null,
    hasMore,
    loadingMore,
    loadMoreError,
    loadMore,
    refetch,
  };
}

export function useListing(id) {
  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!id) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset before the one-time fetch
    setLoading(true);
    setError(null);
    getListingById(id)
      .then(setListing)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  return { listing, loading, error };
}

export function useSellerListings(sellerId) {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!sellerId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset before the one-time fetch
    setLoading(true);
    setError(null);
    getSellerListings(sellerId)
      .then(setListings)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [sellerId]);

  return { listings, loading, error };
}

export function useFeaturedListings() {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getFeaturedListings()
      .then(setListings)
      .finally(() => setLoading(false));
  }, []);

  return { listings, loading };
}
