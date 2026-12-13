/* eslint-disable react-refresh/only-export-components -- context + hook live together */
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  getMAToken,
  setMAToken,
  clearMAToken,
  getMAProfile,
  loginMarketplaceAdmin,
  createMarketplaceAdminSession,
} from '../services/marketplaceAdminService';
import { useAuth } from './AuthContext';

const MAContext = createContext(null);

export function MAProvider({ children }) {
  const { currentUser, loading: authLoading } = useAuth();
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const checkAuth = useCallback(async () => {
    try {
      // A live Control Centre session always wins.
      const token = getMAToken();
      if (token) {
        try {
          const { success, admin: profile } = await getMAProfile();
          if (success) {
            setAdmin(profile);
            return;
          }
        } catch {
          // Expired or revoked session: fall through to Firebase auth.
        }
        clearMAToken();
      }

      // Marketplace admins assigned from the super admin dashboard sign in
      // with their normal eHub account. Exchange their Firebase ID token for a
      // Control Centre session when the custom claim is present.
      if (!currentUser) return;

      const tokenResult = await currentUser.getIdTokenResult(true);
      const claims = tokenResult.claims || {};
      if (claims.marketplaceAdmin !== true && claims.role !== 'marketplace_admin') {
        return;
      }

      const idToken = await currentUser.getIdToken();
      const { success, token: sessionToken, admin: profile } =
        await createMarketplaceAdminSession(idToken);
      if (success) {
        setMAToken(sessionToken);
        setAdmin(profile);
      }
    } catch {
      clearMAToken();
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (authLoading) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- session bootstrap is intentional
    checkAuth();
  }, [authLoading, checkAuth]);

  const login = async (username, password) => {
    setError(null);
    try {
      const { success, token, admin: profile, error: loginError } = await loginMarketplaceAdmin(username, password);
      if (success) {
        setMAToken(token);
        setAdmin(profile);
        return { success: true };
      } else {
        setError(loginError || 'Invalid username or password');
        return { success: false, error: loginError || 'Invalid username or password' };
      }
    } catch (err) {
      const msg = err?.response?.data?.error || 'Login failed. Please try again.';
      setError(msg);
      return { success: false, error: msg };
    }
  };

  const logout = () => {
    clearMAToken();
    setAdmin(null);
  };

  const value = {
    admin,
    loading,
    error,
    login,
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