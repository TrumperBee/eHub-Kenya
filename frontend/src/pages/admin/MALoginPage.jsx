import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Mail, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useMA, checkMarketplaceAdminAccess } from '../../context/MarketplaceAdminContext';
import { auth } from '../../services/firebase';
import PasswordInput from '../../components/common/PasswordInput';
import NoIndexMeta from '../../components/common/NoIndexMeta';
import {
  loginErrorMessage,
  googleAuthErrorMessage,
  isGoogleOnlyAccountError,
  GOOGLE_ONLY_LOGIN_MESSAGE,
} from '../../utils/authErrors';

const ACCESS_DENIED_MESSAGE = 'This account does not have access.';

export default function MALoginPage() {
  const navigate = useNavigate();
  const { currentUser, loading: authLoading, login, loginWithGoogle, logout } = useAuth();
  const { admin, loading: maLoading } = useMA();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const deniedForUidRef = useRef(null);

  // Users who are already signed in with the marketplaceAdmin claim go straight
  // to the dashboard. A signed-in account without the claim is signed out and
  // told it does not have access.
  useEffect(() => {
    if (authLoading) return;

    if (!currentUser) {
      deniedForUidRef.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- auth state sync
      setCheckingSession(false);
      return;
    }

    if (maLoading) {
      setCheckingSession(true);
      return;
    }

    if (admin) {
      navigate('/marketplace-admin/dashboard', { replace: true });
      return;
    }

    if (deniedForUidRef.current === currentUser.uid) {
      setCheckingSession(false);
      return;
    }
    deniedForUidRef.current = currentUser.uid;
    setError(ACCESS_DENIED_MESSAGE);
    setCheckingSession(false);
    Promise.resolve(logout()).catch(() => {});
  }, [authLoading, currentUser, maLoading, admin, navigate, logout]);

  const goToDashboard = () => {
    navigate('/marketplace-admin/dashboard', { replace: true });
  };

  const verifyAccess = async (user) => {
    const { allowed } = await checkMarketplaceAdminAccess(user, { forceRefresh: true });
    if (!allowed) {
      await logout();
      setError(ACCESS_DENIED_MESSAGE);
      return false;
    }
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmed = email.trim();
    if (!trimmed || !password) {
      setError('Please enter your email and password.');
      return;
    }
    setLoading(true);
    try {
      const credential = await login(trimmed, password);
      if (await verifyAccess(credential.user)) {
        goToDashboard();
      }
    } catch (err) {
      setError(isGoogleOnlyAccountError(err) ? GOOGLE_ONLY_LOGIN_MESSAGE : loginErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    try {
      await loginWithGoogle();
      const user = auth.currentUser;
      if (user && (await verifyAccess(user))) {
        goToDashboard();
      }
    } catch (err) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        return;
      }
      setError(googleAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-konami-text">
      <NoIndexMeta />
      <div className="h-2 w-full shrink-0" style={{ background: '#003BFF' }} />
      <div className="flex-1 flex items-center justify-center px-4 py-10">
        {authLoading || checkingSession ? (
          <div className="flex flex-col items-center gap-3 text-konami-text-muted">
            <Loader2 size={28} className="animate-spin" style={{ color: '#003BFF' }} />
            <p className="text-sm">Checking your account...</p>
          </div>
        ) : (
          <div className="w-full max-w-sm">
            <div className="text-center mb-7">
              <img src="/logo.png" alt="eHub Market" className="h-12 w-auto mx-auto mb-3" />
              <span
                className="inline-block text-[10px] font-heading font-bold uppercase tracking-[0.18em] px-2.5 py-1 rounded-full mb-3"
                style={{ background: '#FFF100', color: '#111111' }}
              >
                Control Centre
              </span>
              <h1 className="font-heading text-2xl font-extrabold">Marketplace Admin Sign In</h1>
              <p className="text-sm text-konami-text-muted mt-1">
                Sign in with your eHub Market account to continue.
              </p>
            </div>

            <div
              className="bg-white rounded-2xl p-6 shadow-card border border-konami-mid-gray"
              style={{ borderTop: '4px solid #003BFF' }}
            >
              {error && (
                <div
                  className="mb-4 p-3 rounded-lg text-sm"
                  role="alert"
                  style={{
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#B91C1C',
                  }}
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="ma-email" className="block text-xs font-semibold mb-1.5">
                    Email
                  </label>
                  <div className="relative">
                    <Mail
                      size={18}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-konami-text-muted pointer-events-none"
                    />
                    <input
                      id="ma-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="input-field pl-10"
                      placeholder="you@example.com"
                      autoComplete="email"
                      disabled={loading}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="ma-password" className="block text-xs font-semibold">
                      Password
                    </label>
                    <Link
                      to="/forgot-password"
                      className="text-xs font-semibold hover:underline"
                      style={{ color: '#003BFF' }}
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <PasswordInput
                    id="ma-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    disabled={loading}
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl font-heading font-bold text-sm uppercase tracking-wider text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  style={{ background: '#003BFF' }}
                  onMouseEnter={(e) => { if (!loading) e.currentTarget.style.background = '#0030D9'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = '#003BFF'; }}
                >
                  {loading && <Loader2 size={16} className="animate-spin" />}
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-konami-mid-gray" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-2 text-konami-text-muted">or</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 border border-konami-mid-gray rounded-xl text-sm font-medium text-konami-text hover:bg-konami-light-gray transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                Sign in with Google
              </button>
            </div>

            <Link
              to="/"
              className="mt-6 flex items-center justify-center gap-1.5 text-xs text-konami-text-muted hover:text-konami-text transition-colors"
            >
              <ArrowLeft size={14} />
              Back to eHub Market
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
