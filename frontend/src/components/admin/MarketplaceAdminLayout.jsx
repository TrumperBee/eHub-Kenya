import { useEffect, useState } from 'react';
import { useNavigate, useLocation, Outlet } from 'react-router-dom';
import { useMA } from '../../context/MarketplaceAdminContext';
import { getNotifications } from '../../services/marketplaceAdminService';
import { Icon, T } from '../../pages/admin/components/MAUI';

const DASHBOARD_ROOT = '/marketplace-admin/dashboard';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: 'home', href: DASHBOARD_ROOT },
  { id: 'sellers', label: 'Sellers', icon: 'users', href: `${DASHBOARD_ROOT}/sellers` },
  { id: 'orders', label: 'Orders', icon: 'cart', href: `${DASHBOARD_ROOT}/orders` },
  { id: 'sold-accounts', label: 'Sold Accounts', icon: 'receipt', href: `${DASHBOARD_ROOT}/sold-accounts` },
  { id: 'payouts', label: 'Payouts', icon: 'wallet', href: `${DASHBOARD_ROOT}/payouts` },
  { id: 'listings', label: 'Listings', icon: 'package', href: `${DASHBOARD_ROOT}/listings` },
  { id: 'campaigns', label: 'Bulk Email', icon: 'mail', href: `${DASHBOARD_ROOT}/campaigns` },
];

const NOTIFICATION_META = {
  seller_application: { icon: 'userPlus', color: '#60A5FA', bg: 'rgba(96,165,250,0.16)' },
  dispute: { icon: 'alert', color: '#FB923C', bg: 'rgba(249,115,22,0.16)' },
  stale_order: { icon: 'clock', color: '#FACC15', bg: 'rgba(202,138,4,0.18)' },
  seller_warning: { icon: 'shield', color: '#F87171', bg: 'rgba(220,38,38,0.16)' },
};

function activeTabFromPath(pathname) {
  const segment = pathname.replace(DASHBOARD_ROOT, '').replace(/^\/+/, '').split('/')[0];
  return NAV_ITEMS.find((item) => item.id === segment)?.id || 'overview';
}

function formatTime(timeStr) {
  try {
    const diff = Date.now() - new Date(timeStr).getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  } catch {
    return '';
  }
}

function Brand({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div
        className="rounded-xl flex items-center justify-center shrink-0"
        style={{ width: compact ? 32 : 38, height: compact ? 32 : 38, background: T.blue }}
      >
        <Icon name="package" size={compact ? 17 : 20} strokeWidth={2.2} />
      </div>
      <div className="min-w-0">
        <p className={`font-bold leading-none tracking-tight ${compact ? 'text-base' : 'text-lg'}`}>
          <span style={{ color: T.blue }}>eHub</span> <span className="text-white">Market</span>
        </p>
        <p className="text-[10px] mt-1 uppercase tracking-[0.18em]" style={{ color: T.muted }}>
          {compact ? 'Admin' : 'Admin Panel'}
        </p>
      </div>
    </div>
  );
}

function NotificationButton({ unreadCount, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative rounded-lg flex items-center justify-center transition-colors"
      style={{ width: 38, height: 38, background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.75)' }}
      aria-label="Notifications"
    >
      <Icon name="bell" size={19} />
      {unreadCount > 0 && (
        <span
          className="absolute flex items-center justify-center rounded-full font-bold text-white"
          style={{
            top: 3,
            right: 3,
            minWidth: 16,
            height: 16,
            padding: '0 4px',
            fontSize: 9,
            background: T.red,
            border: '2px solid #001450',
          }}
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </button>
  );
}

export default function MarketplaceAdminLayout() {
  const { admin, loading: authLoading, logout } = useMA();
  const navigate = useNavigate();
  const location = useLocation();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const activeTab = activeTabFromPath(location.pathname);
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  useEffect(() => {
    if (!authLoading && !admin) {
      navigate('/marketplace-admin', { replace: true });
    }
  }, [admin, authLoading, navigate]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') setNotificationsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const fetchNotifications = async () => {
    try {
      setNotificationsLoading(true);
      const payload = await getNotifications();
      if (payload.success) {
        setNotifications(payload.notifications || []);
        setUnreadCount(payload.unreadCount || 0);
      }
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    } finally {
      setNotificationsLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on sign-in is intentional
    if (admin) fetchNotifications();
  }, [admin]);

  const handleLogout = async () => {
    await logout();
    navigate('/marketplace-admin');
  };

  const openNotifications = () => {
    setNotificationsOpen((open) => !open);
    if (!notificationsOpen) fetchNotifications();
  };

  const handleNotificationClick = (notification) => {
    setNotificationsOpen(false);
    if (notification.link) {
      navigate(`${DASHBOARD_ROOT}${notification.link}`);
    }
  };

  const goTo = (href) => {
    setNotificationsOpen(false);
    navigate(href);
  };

  const adminName = admin?.displayName || admin?.username || 'Admin';

  return (
    <div className="min-h-screen text-white overflow-x-hidden" style={{ background: T.navy, fontFamily: 'Inter, sans-serif' }}>
      {/* Mobile top header */}
      <header
        className="md:hidden fixed top-0 inset-x-0 z-40 h-14 px-4 flex items-center justify-between"
        style={{ background: T.navy, borderBottom: `1px solid ${T.border}` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="rounded-lg flex items-center justify-center shrink-0"
            style={{ width: 28, height: 28, background: T.blue }}
          >
            <Icon name="package" size={15} strokeWidth={2.2} />
          </div>
          <p className="text-[15px] font-bold leading-none truncate">
            <span style={{ color: T.blue }}>eHub</span> <span className="text-white">Admin</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <NotificationButton unreadCount={unreadCount} onClick={openNotifications} />
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg flex items-center justify-center"
            style={{ width: 38, height: 38, background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.75)' }}
            aria-label="Log out"
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
      </header>

      {/* Desktop sidebar */}
      <aside
        className="hidden md:flex fixed inset-y-0 left-0 z-40 flex-col"
        style={{ width: 240, background: T.navy, borderRight: `1px solid ${T.border}` }}
      >
        <div className="h-20 px-5 flex items-center" style={{ borderBottom: `1px solid ${T.border}` }}>
          <Brand />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Dashboard sections">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goTo(item.href)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors"
                style={{
                  background: isActive ? 'rgba(255,255,255,0.07)' : 'transparent',
                  borderLeft: `3px solid ${isActive ? T.blue : 'transparent'}`,
                  color: isActive ? '#FFFFFF' : 'rgba(255,255,255,0.62)',
                }}
              >
                <Icon name={item.icon} size={19} />
                <span className="text-sm font-semibold">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3" style={{ borderTop: `1px solid ${T.border}` }}>
          <div className="flex items-center gap-3 px-2 py-2">
            <div
              className="rounded-full flex items-center justify-center text-sm font-bold shrink-0"
              style={{ width: 34, height: 34, background: T.blue }}
            >
              {adminName[0]?.toUpperCase() || 'A'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{adminName}</p>
              <p className="text-[11px] truncate" style={{ color: T.muted }}>Marketplace Admin</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-lg transition-colors"
              style={{ color: 'rgba(255,255,255,0.45)' }}
              aria-label="Log out"
              title="Log out"
            >
              <Icon name="logout" size={17} />
            </button>
          </div>
        </div>
      </aside>

      {/* Desktop top bar */}
      <header
        className="hidden md:flex fixed top-0 right-0 z-30 h-16 items-center justify-between px-6"
        style={{ left: 240, background: T.card, borderBottom: `1px solid ${T.border}` }}
      >
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: T.muted }}>
            Marketplace Admin
          </p>
          <h1 className="text-lg font-bold leading-tight truncate">{activeNav.label}</h1>
        </div>
        <div className="flex items-center gap-3">
          <NotificationButton unreadCount={unreadCount} onClick={openNotifications} />
          <div className="h-7 w-px" style={{ background: T.border }} />
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="rounded-full flex items-center justify-center text-xs font-bold shrink-0"
              style={{ width: 30, height: 30, background: 'rgba(0,59,255,0.25)', color: '#AFC4FF' }}
            >
              {adminName[0]?.toUpperCase() || 'A'}
            </div>
            <span className="text-sm font-semibold truncate max-w-[160px]">{adminName}</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors"
            style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.72)' }}
          >
            <Icon name="logout" size={15} />
            Log out
          </button>
        </div>
      </header>

      {/* Notifications */}
      {notificationsOpen && (
        <>
          <div
            className="fixed inset-0 z-40 md:hidden"
            style={{ background: 'rgba(0,6,26,0.62)' }}
            onClick={() => setNotificationsOpen(false)}
          />
          <aside
            className="fixed z-50 left-3 right-3 top-[60px] sm:left-auto sm:right-3 sm:w-[360px] md:top-[72px]"
            style={{
              background: T.card,
              border: `1px solid ${T.border}`,
              borderRadius: 14,
              boxShadow: '0 24px 70px rgba(0,0,0,0.45)',
              maxHeight: '72vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
            aria-label="Notifications"
          >
            <div className="flex items-center justify-between px-4 py-3 shrink-0" style={{ borderBottom: `1px solid ${T.border}` }}>
              <div>
                <p className="text-sm font-bold">Notifications</p>
                <p className="text-[11px]" style={{ color: T.muted }}>
                  {unreadCount > 0 ? `${unreadCount} need attention` : 'You are all caught up'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                className="p-1.5 rounded-md"
                style={{ background: 'rgba(255,255,255,0.06)', color: T.secondary }}
                aria-label="Close notifications"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              {notificationsLoading ? (
                <div className="p-3 space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="ma-skeleton rounded-lg" style={{ height: 62 }} />
                  ))}
                </div>
              ) : notifications.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <div
                    className="w-11 h-11 rounded-full mx-auto mb-3 flex items-center justify-center"
                    style={{ background: 'rgba(0,59,255,0.15)', color: '#8FB0FF' }}
                  >
                    <Icon name="bell" size={20} />
                  </div>
                  <p className="text-sm font-semibold">No notifications</p>
                  <p className="text-xs mt-1" style={{ color: T.muted }}>New activity will show up here.</p>
                </div>
              ) : (
                <div>
                  {notifications.map((notif, index) => {
                    const meta = NOTIFICATION_META[notif.type] || {
                      icon: 'bell',
                      color: '#8FB0FF',
                      bg: 'rgba(0,59,255,0.15)',
                    };
                    return (
                      <button
                        key={`${notif.type}-${notif.time}-${index}`}
                        type="button"
                        onClick={() => handleNotificationClick(notif)}
                        className="w-full flex items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/5"
                        style={{ borderBottom: `1px solid rgba(255,255,255,0.06)` }}
                      >
                        <span
                          className="rounded-full flex items-center justify-center shrink-0 mt-0.5"
                          style={{ width: 30, height: 30, background: meta.bg, color: meta.color }}
                        >
                          <Icon name={meta.icon} size={15} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold">{notif.title}</span>
                          <span className="block text-xs mt-0.5" style={{ color: T.secondary }}>{notif.message}</span>
                          <span className="block text-[10px] mt-1" style={{ color: T.muted }}>{formatTime(notif.time)}</span>
                        </span>
                        <Icon name="chevronRight" size={14} className="mt-2 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </>
      )}

      {/* Main content */}
      <main className="pt-14 md:pt-16 md:pl-[240px] min-h-screen">
        <div className="w-full max-w-[1200px] mx-auto p-4 pb-[88px] md:p-6 md:pb-8">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40"
        style={{
          background: T.navy,
          borderTop: `1px solid ${T.border}`,
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
        aria-label="Dashboard sections"
      >
        <div className="grid grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goTo(item.href)}
                className="flex flex-col items-center justify-center gap-1 px-0.5 text-center transition-colors"
                style={{ minHeight: 60, paddingTop: 6, paddingBottom: 6, color: isActive ? T.blue : 'rgba(255,255,255,0.4)' }}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon
                  name={item.icon}
                  size={20}
                  strokeWidth={isActive ? 2.4 : 2}
                  style={isActive ? { color: T.blue, filter: 'drop-shadow(0 0 6px rgba(0,59,255,0.6))' } : undefined}
                />
                <span className="text-[9px] font-semibold leading-[1.15] break-words">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
