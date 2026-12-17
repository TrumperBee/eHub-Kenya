/* eslint-disable react-refresh/only-export-components -- context + hook live together */
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { ADMIN_EMAIL } from '../utils/constants';

const MAContext = createContext(null);

export function isSuperAdminEmail(email) {
  return Boolean(ADMIN_EMAIL) && email === ADMIN_EMAIL;
}

/**
 * A Control Centre session is simply the user's eHub Market Firebase session.
 * Access is granted by the marketplaceAdmin custom claim; the super admin
 * identity is allowed through so it can use the same dashboard.
 */
export async function checkMarketplaceAdminAccess(user, { forceRefresh = false } = {}) {
  if (!user) return { allowed: false, claims: {} };
  try {
    const tokenResult = await user.getIdTokenResult(forceRefresh);
    const claims = tokenResult?.claims || {};
    const allowed = claims.marketplaceAdmin === true || isSuperAdminEmail(user.email);
    return { allowed, claims };
  } catch {
    return { allowed: false, claims: {} };
  }
}

export function MAProvider({ children }) {
  const {
    currentUser,
    userProfile,
    loading: authLoading,
    logout: signOutUser,
  } = useAuth();
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return undefined;

    let active = true;

    const resolve = async () => {
      if (!currentUser) {
        if (active) {
          setAdmin(null);
          setLoading(false);
        }
        return;
      }

      if (active) setLoading(true);
      const { allowed } = await checkMarketplaceAdminAccess(currentUser, { forceRefresh: true });

      if (!active) return;

      if (!allowed) {
        setAdmin(null);
        setLoading(false);
        return;
      }

      setAdmin({
        adminId: currentUser.uid,
        uid: currentUser.uid,
        username: userProfile?.username || '',
        displayName:
          userProfile?.displayName || currentUser.displayName || userProfile?.username || '',
        email: currentUser.email || '',
        photoURL: userProfile?.photoURL || currentUser.photoURL || null,
      });
      setLoading(false);
    };

    resolve();

    return () => {
      active = false;
    };
  }, [authLoading, currentUser, userProfile]);

  const logout = useCallback(async () => {
    setAdmin(null);
    await signOutUser();
  }, [signOutUser]);

  const value = {
    admin,
    loading,
    logout,
    isAuthenticated: !!admin,
  };

  return <MAContext.Provider value={value}>{children}</MAContext.Provider>;
}

export function useMA() {
  const ctx = useContext(MAContext);
  if (!ctx) throw new Error('useMA must be used within MAProvider');
  return ctx;
}
