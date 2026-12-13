import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMA } from '../../context/MarketplaceAdminContext';
import { Loader2, Eye, EyeOff } from 'lucide-react';

export default function MALoginPage() {
  const navigate = useNavigate();
  const { admin, loading: authLoading, login } = useMA();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Users with the marketplaceAdmin claim are signed in automatically from
  // their existing eHub session, so never show them the legacy password form.
  useEffect(() => {
    if (!authLoading && admin) {
      navigate('/marketplace-admin/dashboard', { replace: true });
    }
  }, [admin, authLoading, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await login(username.trim(), password);
    if (result.success) {
      navigate('/marketplace-admin/dashboard', { replace: true });
    } else {
      setError(result.error);
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#001450] px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="font-heading text-2xl font-bold text-white">Admin Login</h1>
          <p className="text-gray-500 text-sm mt-1">Marketplace Admin Portal</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-[#001E7A] rounded-2xl p-6 border border-white/10">
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-900/30 border border-red-500/30 text-red-300 text-sm">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="username" className="block text-xs font-semibold text-gray-300 mb-1.5">
                Username
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-3 rounded-lg bg-[#001450] border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-konami-blue focus:border-transparent"
                placeholder="Enter username"
                autoComplete="username"
                disabled={loading}
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold text-gray-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg bg-[#001450] border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-konami-blue focus:border-transparent pr-12"
                  placeholder="Enter password"
                  autoComplete="current-password"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-lg font-bold text-sm uppercase tracking-wider text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: '#003BFF' }}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  Signing in...
                </span>
              ) : (
                'Sign In'
              )}
            </button>
          </div>
        </form>

        <p className="text-center text-gray-500 text-xs mt-6">
          No registration · No recovery · Direct access only
        </p>
      </div>
    </div>
  );
}