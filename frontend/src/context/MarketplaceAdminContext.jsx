import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getMAToken, setMAToken, clearMAToken } from '../services/marketplaceAdminService';
import { getMAProfile, loginMarketplaceAdmin } from '../services/marketplaceAdminService';

const MAContext = createContext(null);

export function MAProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const checkAuth = useCallback(async () => {
    const token = getMAToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const { success, admin: profile } = await getMAProfile();
      if (success) {
        setAdmin(profile);
      } else {
        clearMAToken();
      }
    } catch (err) {
      clearMAToken();
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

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