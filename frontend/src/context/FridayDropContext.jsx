import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { getActiveDrops } from '../services/fridayDropsService';
import { classifyDrop } from '../utils/fridayUtils';

const FridayDropContext = createContext({ getDropForListing: () => null, approvedDrops: [] });

export function FridayDropProvider({ children }) {
  const [approvedDrops, setApprovedDrops] = useState([]);

  // One-time read: this provider wraps every public page, so it must not keep
  // a Firestore listen stream open for search engine crawlers.
  useEffect(() => {
    let active = true;
    getActiveDrops()
      .then((items) => {
        if (active) setApprovedDrops(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Returns the most relevant approved drop for a listing within its active/scheduled
  // window, tagged with its classified state ('live' | 'scheduled'), or null when there is
  // no in-window drop (covers expired/past drops so listings revert to normal pricing).
  const getDropForListing = useCallback(
    (listingId) => {
      if (!listingId) return null;
      const now = new Date();
      const candidates = approvedDrops
        .filter((d) => d.listingId === listingId)
        .map((d) => ({ ...d, state: classifyDrop(d, now) }))
        .filter((d) => d.state === 'live' || d.state === 'scheduled')
        .sort((a, b) => {
          if (a.state === b.state) return b.dropPrice - a.dropPrice;
          return a.state === 'live' ? -1 : 1;
        });
      return candidates[0] || null;
    },
    [approvedDrops]
  );

  return (
    <FridayDropContext.Provider value={{ getDropForListing, approvedDrops }}>
      {children}
    </FridayDropContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- hook paired with its provider
export function useFridayDrop() {
  return useContext(FridayDropContext);
}
