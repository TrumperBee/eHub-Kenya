import { useState, useEffect } from 'react';
import { useNavigate, useLocation, Outlet } from 'react-router-dom';
import { useMA } from '../../context/MarketplaceAdminContext';
import { Bell, LogOut, Menu, X, ChevronRight } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: 'Home', href: '/marketplace-admin/dashboard' },
  { id: 'sellers', label: 'Sellers', icon: 'Users', href: '/marketplace-admin/dashboard/sellers' },
  { id: 'orders', label: 'Orders', icon: 'ShoppingCart', href: '/marketplace-admin/dashboard/orders' },
  { id: 'payouts', label: 'Payouts', icon: 'Wallet', href: '/marketplace-admin/dashboard/payouts' },
  { id: 'listings', label: 'Listings', icon: 'Package', href: '/marketplace-admin/dashboard/listings' },
];

function NavIcon({ name, className }) {
  const icons = {
    Home: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
    Users: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    ShoppingCart: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
        <circle cx="9" cy="21" r="1" />
        <circle cx="20" cy="21" r="1" />
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
      </svg>
    ),
    Wallet: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
        <path d="M21 12V7H5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5" />
        <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
        <path d="M18 12a2 2 0 0 0 0-4 2 2 0 0 0 0 4" />
      </svg>
    ),
    Package: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    ),
  };
  return icons[name] || icons.Home;
}

export default function MarketplaceAdminLayout() {
  const { admin, logout } = useMA();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const currentPath = location.pathname.replace('/marketplace-admin/dashboard', '') || '/overview';
  const activeNav = NAV_ITEMS.find(item => currentPath.startsWith(item.id)) || NAV_ITEMS[0];

  const fetchNotifications = async () => {
    try {
      setNotificationsLoading(true);
      const { getNotifications } = await import('../../services/marketplaceAdminService');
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
    if (admin) {
      fetchNotifications();
    }
  }, [admin]);

  const handleLogout = () => {
    logout();
    navigate('/marketplace-admin');
  };

  const handleNotificationClick = (notification) => {
    setNotificationsOpen(false);
    if (notification.link) {
      navigate(`/marketplace-admin/dashboard${notification.link}`);
    }
  };

  const formatTime = (timeStr) => {
    try {
      const date = new Date(timeStr);
      const diff = Date.now() - date.getTime();
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return 'Just now';
      if (minutes < 60) return `${minutes}m ago`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}h ago`;
      const days = Math.floor(hours / 24);
      return `${days}d ago`;
    } catch {
      return '';
    }
  };

  const notificationIcons = {
    seller_application: '👤',
    dispute: '⚠',
    stale_order: '⏳',
    seller_warning: '🚨',
  };

  return (
    <div className="min-h-screen bg-[#001450] text-white">
      {/* Mobile Header */}
      <header className="lg:hidden fixed top-0 left-0 right-0 z-40 flex items-center justify-between px-4 py-3" style={{ background: '#001E7A', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="flex items-center gap-3">
          <button onClick={() => setSidebarOpen(true)} className="p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.1)' }}>
            <Menu size={24} />
          </button>
          <span className="font-heading text-lg font-bold">eHub Market Admin</span>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => { setNotificationsOpen(!notificationsOpen); fetchNotifications(); }}
            className="relative p-2 rounded-lg" 
            style={{ background: 'rgba(255,255,255,0.1)' }}
            aria-label="Notifications"
          >
            <Bell size={24} />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-5 rounded-full bg-red-500 text-[10px] font-bold flex items-center justify-center px-1.5">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
          <button onClick={handleLogout} className="p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.1)' }}>
            <LogOut size={24} />
          </button>
        </div>
      </header>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:w-64 lg:z-40 flex flex-col" style={{ background: '#001450', borderRight: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="p-6 border-b" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#003BFF' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>
            <div>
              <p className="font-heading text-lg font-bold">eHub Market</p>
              <p className="text-xs text-white/50">Admin Dashboard</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = activeNav.id === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(`/marketplace-admin/dashboard${item.href.replace('/marketplace-admin/dashboard', '')}`)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all text-left ${
                  isActive
                    ? 'bg-[#003BFF] text-white'
                    : 'text-white/70 hover:bg-white/5 hover:text-white'
                }`}
              >
                <NavIcon name={item.icon} className="w-5 h-5 shrink-0" />
                <span className="font-medium">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <div className="flex items-center justify-between px-3 py-2">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-heading font-bold" style={{ background: '#003BFF' }}>
                {admin?.displayName?.[0] || 'A'}
              </div>
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{admin?.displayName || 'Admin'}</p>
                <p className="text-xs text-white/50">Marketplace Admin</p>
              </div>
            </div>
            <button onClick={handleLogout} className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/5 transition-colors">
              <LogOut size={20} />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50" onClick={() => setSidebarOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <aside className="absolute inset-y-0 left-0 w-72 flex flex-col" style={{ background: '#001450' }}>
            <div className="p-4 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
              <span className="font-heading text-lg font-bold">Navigation</span>
              <button onClick={() => setSidebarOpen(false)} className="p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.1)' }}>
                <X size={24} />
              </button>
            </div>
            <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const isActive = activeNav.id === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => { navigate(`/marketplace-admin/dashboard${item.href.replace('/marketplace-admin/dashboard', '')}`); setSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all text-left ${
                      isActive
                        ? 'bg-[#003BFF] text-white'
                        : 'text-white/70 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <NavIcon name={item.icon} className="w-5 h-5 shrink-0" />
                    <span className="font-medium">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Notifications Panel */}
      {notificationsOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setNotificationsOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <aside className="absolute top-0 right-0 bottom-0 w-full max-w-sm flex flex-col" style={{ background: '#001E7A' }}>
            <div className="p-4 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
              <h3 className="font-heading font-bold">Notifications</h3>
              <button onClick={() => setNotificationsOpen(false)} className="p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.1)' }}>
                <X size={24} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {notificationsLoading ? (
                <div className="p-4 space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-16 animate-pulse rounded-xl" style={{ background: 'rgba(255,255,255,0.05)' }} />
                  ))}
                </div>
              ) : notifications.length === 0 ? (
                <div className="p-8 text-center text-white/50">
                  <Bell size={32} className="mx-auto mb-2" />
                  <p>No notifications</p>
                </div>
              ) : (
                <div className="divide-y" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                  {notifications.map((notif) => (
                    <button
                      key={notif.type + notif.time}
                      onClick={() => handleNotificationClick(notif)}
                      className="w-full p-4 text-left hover:bg-white/5 transition-colors"
                    >
                      <div className="flex items-start gap-3">
                        <span className="text-xl shrink-0">{notificationIcons[notif.type] || '🔔'}</span>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm">{notif.title}</p>
                          <p className="text-xs text-white/60 mt-0.5">{notif.message}</p>
                          <p className="text-[11px] text-white/40 mt-1">{formatTime(notif.time)}</p>
                        </div>
                        <ChevronRight size={16} className="text-white/40 shrink-0" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="lg:ml-64 pt-16 lg:pt-0 min-h-screen">
        <div className="p-4 lg:p-6 pb-24 lg:pb-8">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around" style={{ background: '#001E7A', borderTop: '1px solid rgba(255,255,255,0.1)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {NAV_ITEMS.map((item) => {
          const isActive = activeNav.id === item.id;
          return (
            <button
              key={item.id}
              onClick={() => navigate(`/marketplace-admin/dashboard${item.href.replace('/marketplace-admin/dashboard', '')}`)}
              className={`flex flex-col items-center gap-1 px-4 py-2.5 transition-colors ${
                isActive ? 'text-[#003BFF]' : 'text-white/50'
              }`}
            >
              <NavIcon name={item.icon} className="w-6 h-6" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}