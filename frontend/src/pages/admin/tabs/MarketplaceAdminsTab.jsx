import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AlertTriangle, Search, Shield, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { getAllUsers } from '../../../services/usersService';
import { BACKEND_URL } from '../../../utils/constants';

const DAY_MS = 24 * 60 * 60 * 1000;

function displayNameOf(user) {
  return user?.displayName || user?.username || user?.email || 'Unnamed user';
}

function assignedLabel(value) {
  if (!value) return 'Assigned recently';
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return 'Assigned recently';
  const days = Math.max(0, Math.floor((Date.now() - ms) / DAY_MS));
  if (days === 0) return 'Assigned today';
  return `Assigned ${days} day${days === 1 ? '' : 's'} ago`;
}

function lastSignInLabel(value) {
  if (!value) return 'Never signed in';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function Avatar({ user, size = 40 }) {
  const name = displayNameOf(user).trim();
  const initial = name.charAt(0).toUpperCase() || '?';
  const style = { width: size, height: size, borderRadius: '50%', flexShrink: 0 };

  if (user?.photoURL) {
    return <img src={user.photoURL} alt="" className="object-cover" style={style} />;
  }

  return (
    <span
      className="inline-flex items-center justify-center font-heading font-bold text-white"
      style={{ ...style, background: '#003BFF', fontSize: Math.max(12, Math.round(size * 0.4)) }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

export default function MarketplaceAdminsTab() {
  const { currentUser } = useAuth();

  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [search, setSearch] = useState('');
  const [directory, setDirectory] = useState([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const directoryRequested = useRef(false);
  const searchRef = useRef(null);

  const [selectedUser, setSelectedUser] = useState(null);
  const [adminToRevoke, setAdminToRevoke] = useState(null);
  const [assigning, setAssigning] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const loadAdmins = useCallback(async () => {
    if (!currentUser) return;
    setLoadError('');
    try {
      const idToken = await currentUser.getIdToken();
      const { data } = await axios.get(`${BACKEND_URL}/api/admin/marketplace-admins`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (data.success) {
        setAdmins(Array.isArray(data.admins) ? data.admins : []);
      } else {
        setLoadError(data.error || 'Unexpected response from the server.');
      }
    } catch (err) {
      const message = err?.response?.data?.error || 'Failed to load marketplace admins';
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial admin list load
    loadAdmins();
  }, [loadAdmins]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (!searchRef.current?.contains(event.target)) setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const loadDirectory = useCallback(async () => {
    if (directoryRequested.current) return;
    directoryRequested.current = true;
    setDirectoryLoading(true);
    setDirectoryError('');
    try {
      const rows = await getAllUsers();
      setDirectory(rows);
    } catch {
      directoryRequested.current = false;
      setDirectoryError('Could not load users. Please try again.');
    } finally {
      setDirectoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (search.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lazy directory load
      loadDirectory();
    }
  }, [search, loadDirectory]);

  const adminUids = useMemo(() => new Set(admins.map((admin) => admin.uid)), [admins]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return directory
      .filter((user) => !adminUids.has(user.uid))
      .filter((user) => {
        const haystack = [user.displayName, user.username, user.email]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(term);
      })
      .slice(0, 8);
  }, [directory, search, adminUids]);

  const openAssign = (user) => {
    setSelectedUser(user);
    setDropdownOpen(false);
  };

  const handleAssign = async () => {
    if (!selectedUser || !currentUser || assigning) return;
    setAssigning(true);
    try {
      const idToken = await currentUser.getIdToken();
      const { data } = await axios.post(
        `${BACKEND_URL}/api/admin/assign-marketplace-admin`,
        { uid: selectedUser.uid },
        { headers: { Authorization: `Bearer ${idToken}` } }
      );

      if (!data.success) {
        toast.error(data.error || 'Failed to assign marketplace admin access');
        return;
      }

      const assigned = data.admin || {
        uid: selectedUser.uid,
        displayName: selectedUser.displayName || '',
        username: selectedUser.username || '',
        email: selectedUser.email || '',
        photoURL: selectedUser.photoURL || null,
        assignedAt: new Date().toISOString(),
        lastSignInAt: selectedUser.lastSignInAt || null,
      };

      setAdmins((prev) => [assigned, ...prev.filter((admin) => admin.uid !== assigned.uid)]);
      toast.success(`${displayNameOf(assigned)} is now a Marketplace Admin`);
      setSelectedUser(null);
      setSearch('');
      setDropdownOpen(false);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to assign marketplace admin access');
    } finally {
      setAssigning(false);
    }
  };

  const handleRevoke = async () => {
    if (!adminToRevoke || !currentUser || revoking) return;
    const target = adminToRevoke;
    setRevoking(true);
    try {
      const idToken = await currentUser.getIdToken();
      await axios.post(
        `${BACKEND_URL}/api/admin/revoke-marketplace-admin`,
        { uid: target.uid },
        { headers: { Authorization: `Bearer ${idToken}` } }
      );

      setAdmins((prev) => prev.filter((admin) => admin.uid !== target.uid));
      toast.success(`${displayNameOf(target)} no longer has Marketplace Admin access`);
      setAdminToRevoke(null);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to revoke marketplace admin access');
    } finally {
      setRevoking(false);
    }
  };

  const searching = Boolean(search.trim());
  const directoryBusy = searching && directoryLoading && matches.length === 0;

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6">
      <div>
        <h3 className="font-heading text-lg font-bold text-konami-text">Marketplace Admins</h3>
        <p className="text-sm text-konami-text-muted mt-1">
          These users have operational access to the Marketplace Control Centre.
        </p>
      </div>

      <div className="card p-5">
        <div className="flex items-center gap-2 mb-2">
          <Search size={15} style={{ color: '#003BFF' }} />
          <label htmlFor="marketplace-admin-search" className="text-sm font-heading font-bold text-konami-text">
            Search users
          </label>
        </div>

        <div ref={searchRef} className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-konami-text-muted pointer-events-none"
          />
          <input
            id="marketplace-admin-search"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setDropdownOpen(true);
            }}
            onFocus={() => setDropdownOpen(true)}
            placeholder="Search by email or username"
            autoComplete="off"
            className="input-field pl-10"
          />

          {dropdownOpen && searching && (
            <div className="absolute z-30 mt-1 w-full bg-white border border-konami-mid-gray rounded-xl shadow-xl overflow-hidden">
              {directoryBusy ? (
                <div className="flex items-center gap-2 px-4 py-4 text-sm text-konami-text-muted">
                  <span
                    className="w-4 h-4 border-2 border-transparent rounded-full animate-spin"
                    style={{ borderTopColor: '#003BFF' }}
                  />
                  Searching users...
                </div>
              ) : directoryError ? (
                <p className="px-4 py-4 text-sm" style={{ color: '#C8102E' }}>
                  {directoryError}
                </p>
              ) : matches.length === 0 ? (
                <p className="px-4 py-4 text-sm text-konami-text-muted">No matching users found.</p>
              ) : (
                <div className="max-h-72 overflow-y-auto">
                  {matches.map((user) => (
                    <button
                      key={user.uid}
                      type="button"
                      onClick={() => openAssign(user)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-konami-light-gray transition-colors"
                      style={{ borderBottom: '1px solid #F3F4F6' }}
                    >
                      <Avatar user={user} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-konami-text truncate">
                          {displayNameOf(user)}
                        </span>
                        <span className="block text-xs text-konami-text-muted truncate">
                          {user.email || 'No email on file'}
                        </span>
                      </span>
                      <span
                        className="shrink-0 text-[10px] font-heading font-bold uppercase tracking-wide"
                        style={{ color: '#003BFF' }}
                      >
                        Make Marketplace Admin
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <p className="text-xs text-konami-text-muted mt-2">
          Search a registered eHub Market user by email or username. Users who are already admins are hidden.
        </p>
      </div>

      <section>
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <div>
            <h3 className="text-sm font-bold text-konami-text">Current Marketplace Admins</h3>
            <p className="text-xs text-konami-text-muted mt-0.5">
              {admins.length === 1 ? '1 user has' : `${admins.length} users have`} Control Centre access.
            </p>
          </div>
          {loading && (
            <span
              className="w-5 h-5 border-2 border-transparent rounded-full animate-spin shrink-0"
              style={{ borderTopColor: '#003BFF' }}
              aria-label="Loading marketplace admins"
            />
          )}
        </div>

        {loadError && !loading && (
          <div
            className="rounded-lg px-3 py-2 text-xs mb-2"
            style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
          >
            {loadError}
          </div>
        )}

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 2 }).map((_, index) => (
              <div key={index} className="card p-4 flex items-center gap-3">
                <span className="rounded-full bg-konami-light-gray" style={{ width: 40, height: 40 }} />
                <div className="flex-1 space-y-2">
                  <div className="h-3 rounded bg-konami-light-gray" style={{ width: '35%' }} />
                  <div className="h-2.5 rounded bg-konami-light-gray" style={{ width: '55%' }} />
                </div>
              </div>
            ))}
          </div>
        ) : admins.length === 0 ? (
          <div className="card p-8 text-center">
            <span
              className="inline-flex items-center justify-center rounded-full mb-3"
              style={{ width: 52, height: 52, background: '#EFF6FF', color: '#003BFF' }}
            >
              <Shield size={26} />
            </span>
            <p className="font-heading text-base font-bold text-konami-text mb-1">
              No marketplace admins assigned.
            </p>
            <p className="text-sm text-konami-text-muted">
              Use the search above to grant access to a trusted user.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {admins.map((admin) => (
              <div
                key={admin.uid}
                className="card p-4 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <Avatar user={admin} size={42} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-konami-text truncate">
                    {displayNameOf(admin)}
                  </p>
                  <p className="text-xs text-konami-text-muted truncate">
                    {admin.email || 'No email on file'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 mt-1.5 text-[11px] text-konami-text-muted">
                    <span>{assignedLabel(admin.assignedAt)}</span>
                    <span>Last sign-in: {lastSignInLabel(admin.lastSignInAt)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAdminToRevoke(admin)}
                  className="inline-flex items-center justify-center rounded-lg px-3 py-2 text-xs font-bold uppercase tracking-wide transition-colors shrink-0"
                  style={{ border: '1px solid #C8102E', color: '#C8102E', background: '#FFFFFF' }}
                >
                  Revoke Access
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => !assigning && setSelectedUser(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-heading text-lg font-bold text-konami-text">Assign Marketplace Admin</h3>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                disabled={assigning}
                className="text-konami-text-muted hover:text-konami-text disabled:opacity-50"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <p className="text-sm text-konami-text leading-relaxed">
              Make <strong>{displayNameOf(selectedUser)}</strong>{selectedUser.email ? ` (${selectedUser.email})` : ''}{' '}
              a Marketplace Admin? They will sign in to the Control Centre with their own eHub Market
              account and password. You will never see or set their password.
            </p>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                disabled={assigning}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-konami-mid-gray text-konami-text hover:bg-konami-light-gray disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAssign}
                disabled={assigning}
                className="flex-1 py-2.5 rounded-xl text-sm font-heading font-bold uppercase tracking-wide text-white disabled:opacity-60"
                style={{ background: '#003BFF' }}
              >
                {assigning ? 'Assigning...' : 'Make Marketplace Admin'}
              </button>
            </div>
          </div>
        </div>
      )}

      {adminToRevoke && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => !revoking && setAdminToRevoke(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: '#FEE2E2', color: '#C8102E' }}
              >
                <AlertTriangle size={18} />
              </span>
              <div>
                <h3 className="font-heading text-lg font-bold text-konami-text">Revoke Access</h3>
                <p className="text-xs text-konami-text-muted">This takes effect immediately.</p>
              </div>
            </div>

            <p className="text-sm text-konami-text leading-relaxed">
              Revoke marketplace admin access from <strong>{displayNameOf(adminToRevoke)}</strong>? They
              will be logged out of the Control Centre immediately.
            </p>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAdminToRevoke(null)}
                disabled={revoking}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-konami-mid-gray text-konami-text hover:bg-konami-light-gray disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRevoke}
                disabled={revoking}
                className="flex-1 py-2.5 rounded-xl text-sm font-heading font-bold uppercase tracking-wide text-white disabled:opacity-60"
                style={{ background: '#C8102E' }}
              >
                {revoking ? 'Revoking...' : 'Revoke Access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
