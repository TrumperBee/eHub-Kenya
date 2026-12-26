import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Menu, X, Bell, LogOut, Shield, ShoppingBag, User, House, Search, HelpCircle, MessageCircle, Package, Store, Plus, BarChart3, Settings, Clipboard, Users, DoorOpen, ArrowRight, Wallet, CheckCircle, AlertTriangle, Bookmark, Flame, LayoutGrid, Inbox, Info } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { ADMIN_EMAIL, ADMIN_ROUTE } from '../../utils/constants';
import { checkMarketplaceAdminAccess } from '../../context/MarketplaceAdminContext';
import { formatRelativeTime } from '../../utils/formatters';
import { isDropLive } from '../../utils/fridayUtils';
import useSellerActionOrders from '../../hooks/useSellerActionOrders';
import Badge from './Badge';
import Avatar from './Avatar';
import FeedbackModal from './FeedbackModal';

export default function Navbar() {
  const { currentUser, userProfile, logout } = useAuth();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const supportUnread = notifications.filter(
    (notification) => notification.type === 'support' && !notification.read
  ).length;
  const actionOrders = useSellerActionOrders(currentUser?.uid);
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [isMarketplaceAdmin, setIsMarketplaceAdmin] = useState(false);
  const dropdownRef = useRef(null);
  const notifRef = useRef(null);

  // Control Centre entry is only rendered for accounts allowed by the same
  // rule the Control Centre itself enforces: the marketplaceAdmin custom claim,
  // or the super admin identity (email) who can use the shared dashboard.
  // Never merely hidden by CSS.
  useEffect(() => {
    let active = true;
    if (!currentUser) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when signed out
      setIsMarketplaceAdmin(false);
      return undefined;
    }
    checkMarketplaceAdminAccess(currentUser)
      .then(({ allowed }) => {
        if (active) setIsMarketplaceAdmin(allowed === true);
      })
      .catch(() => {
        if (active) setIsMarketplaceAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser]);

  const openDrawer = () => { setDrawerOpen(true); document.body.style.overflow = 'hidden'; };
  const closeDrawer = () => { setDrawerOpen(false); document.body.style.overflow = ''; };

  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') closeDrawer(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  useEffect(() => {
    return () => { document.body.style.overflow = ''; };
  }, []);

  useEffect(() => {
    const handleClick = (e) => {
      // The mobile notifications sheet has its own backdrop; the desktop
      // outside-click handler must not close it on the initial mousedown.
      if (window.innerWidth < 768) return;
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setDropdownOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    if (notifOpen) {
      document.body.style.overflow = 'hidden';
    } else if (!drawerOpen) {
      document.body.style.overflow = '';
    }
  }, [notifOpen, drawerOpen]);

  useEffect(() => {
    setDrawerOpen(false);
    setDropdownOpen(false);
    setNotifOpen(false);
    setFeedbackOpen(false);
  }, [location.pathname]);

  const [dropLive, setDropLive] = useState(() => isDropLive());
  useEffect(() => {
    const id = setInterval(() => setDropLive(isDropLive()), 60000);
    return () => clearInterval(id);
  }, []);

  const isActive = (path) => location.pathname === path || location.pathname.startsWith(path + '/');

  const navLinks = [
    { label: 'Home', path: '/' },
    { label: 'Browse', path: '/browse' },
    { label: 'Friday Drops', path: '/friday-drops' },
    { label: 'How It Works', path: '/how-it-works' },
    { label: 'FAQ', path: '/faq' },
    { label: 'About', path: '/about' },
  ];

  const handleLogout = async () => {
    await logout();
    closeDrawer();
    navigate('/');
  };

  const handleNotifClick = (n) => {
    if (!n.read) markAsRead(n.id);
    if (n.type === 'support') navigate('/inbox');
    else if (n.orderId) navigate(`/orders/${n.orderId}`);
    else if (n.type === 'approval') navigate('/transfer-room');
    else if (n.type === 'drop') navigate(n.link || '/friday-drops');
    setNotifOpen(false);
  };

  // Shared between the desktop dropdown and the mobile bottom sheet.
  const renderNotificationList = () => (
    notifications.length === 0 ? (
      <p className="text-sm text-center py-6" style={{ color: 'rgba(255,255,255,0.4)' }}>No notifications yet.</p>
    ) : (
      notifications.map((n) => (
        <button
          key={n.id}
          onClick={() => handleNotifClick(n)}
          className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-white/10 transition-colors"
          style={!n.read ? { background: 'rgba(255,241,0,0.05)' } : {}}
        >
          <span className="text-base shrink-0 mt-0.5">
            {n.type === 'payment' ? <Wallet size={16} /> : n.type === 'order' ? <ShoppingBag size={16} /> : n.type === 'chat' ? <MessageCircle size={16} /> : n.type === 'approval' ? <CheckCircle size={16} /> : n.type === 'drop' ? <Flame size={16} /> : n.type === 'support' ? <Inbox size={16} /> : <Bell size={16} />}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">{n.title}</p>
            <p className="text-xs line-clamp-2 mt-0.5" style={{ color: 'rgba(255,255,255,0.6)' }}>{n.message}</p>
            <p className="text-[10px] mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>{formatRelativeTime(n.createdAt)}</p>
          </div>
          {!n.read && (
            <span className="w-2 h-2 rounded-full shrink-0 mt-1.5" style={{ background: '#FFF100' }} />
          )}
        </button>
      ))
    )
  );

  const isAdmin = currentUser?.email === ADMIN_EMAIL;
  const displayName = userProfile?.sellerDisplayName || userProfile?.displayName || currentUser?.displayName || 'User';
  // Prefer the profile document (manually uploaded photo wins) and fall back to
  // the Firebase Auth photo (Google Sign-In) when the document has none yet.
  const avatarSrc = userProfile?.photoURL || currentUser?.photoURL || '';

  const DrawerNavItem = ({ icon, label, href, activeColor, badge }) => (
    <Link
      to={href}
      onClick={closeDrawer}
      className="flex items-center gap-3.5 mx-2 px-4 rounded-lg transition-colors min-h-[52px]"
      style={{
        color: isActive(href) ? '#FFF100' : '#FFFFFF',
        background: isActive(href) ? 'rgba(255,255,255,0.12)' : 'transparent',
      }}
      onMouseEnter={(e) => { if (!isActive(href)) e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; }}
      onMouseLeave={(e) => { if (!isActive(href)) e.currentTarget.style.background = 'transparent'; }}
    >
      <span style={{ color: isActive(href) ? (activeColor || '#FFF100') : '#FFFFFF', fontSize: 18, width: 20, textAlign: 'center', flexShrink: 0 }}>{icon}</span>
      <span className="font-heading text-sm font-bold uppercase tracking-wide flex-1">{label}</span>
      {badge != null && badge > 0 && <Badge count={badge} />}
    </Link>
  );

  const SectionLabel = ({ label, color }) => (
    <p className="font-heading text-[11px] font-bold uppercase tracking-[0.15em] px-5 pt-5 pb-2" style={{ color: color || '#FFF100' }}>{label}</p>
  );

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 h-[68px]" style={{ background: '#003BFF' }}>
      <div className="max-w-7xl mx-auto px-4 h-full flex items-center justify-between">
        <Link to="/" className="flex items-center">
          <img src="/logo.png" alt="eFootball Hub Kenya" className="h-10 w-auto" />
        </Link>

        <div className="hidden md:flex items-center gap-3 lg:gap-4 xl:gap-5">
          {navLinks.map(link => (
            <Link
              key={link.path}
              to={link.path}
              className="font-heading text-[11px] lg:text-[13px] font-bold uppercase tracking-[0.06em] lg:tracking-[0.1em] transition-colors duration-200 whitespace-nowrap"
              style={{
                color: location.pathname === link.path ? '#FFF100' : '#FFFFFF',
              }}
            >
              {link.path === '/friday-drops' && (
                <span className="inline-flex items-center gap-1.5">
                  <Flame size={13} style={{ color: dropLive ? '#C8102E' : '#FFF100' }} />
                  {link.label}
                  {dropLive && <span className="live-dot" />}
                </span>
              )}
              {link.path !== '/friday-drops' && link.label}
            </Link>
          ))}
          {currentUser && (
            <Link
              to="/saved"
              className="font-heading text-[13px] font-bold uppercase tracking-[0.1em] transition-colors duration-200"
              style={{
                color: location.pathname === '/saved' ? '#FFF100' : '#FFFFFF',
              }}
            >
              Favourites
            </Link>
          )}
          <span className="text-white/30 text-xs">|</span>
        </div>

        <div className="hidden md:flex items-center gap-2">
          {!currentUser ? (
            <>
              <Link to="/login" className="btn-ghost text-sm">Login</Link>
              <Link to="/register" className="btn-primary text-sm !px-6 !py-3">Register</Link>
            </>
          ) : (
            <>
              <div className="relative" ref={notifRef}>
                <button
                  onClick={() => setNotifOpen(!notifOpen)}
                  className="relative p-2 rounded-lg hover:bg-white/10 transition-colors min-h-[48px] min-w-[48px] flex items-center justify-center"
                >
                  <Bell size={20} className="text-white" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-4.5 h-4.5 flex items-center justify-center rounded-full text-white text-[10px] font-bold"
                      style={{ background: '#FFF100', color: '#111111' }}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-full mt-2 w-80 rounded-2xl shadow-card-lg py-2 max-h-96 overflow-y-auto animate-fade-in"
                    style={{ background: '#001E7A', border: '1px solid rgba(255,255,255,0.12)' }}>
                    <div className="flex items-center justify-between px-4 py-2 border-b border-white/10">
                      <p className="text-sm font-heading font-bold text-white">NOTIFICATIONS</p>
                      {unreadCount > 0 && (
                        <button onClick={markAllAsRead} className="text-xs font-medium" style={{ color: '#FFF100' }}>
                          Mark all as read
                        </button>
                      )}
                    </div>
                    <Link
                      to="/inbox"
                      onClick={() => setNotifOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 border-b border-white/10 hover:bg-white/10 transition-colors"
                    >
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: 'rgba(255,241,0,0.14)', color: '#FFF100' }}
                      >
                        <Inbox size={16} />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-bold text-white">Messages from eHub</span>
                        <span className="block text-[11px]" style={{ color: 'rgba(255,255,255,0.6)' }}>
                          Support updates about your orders and account
                        </span>
                      </span>
                      {supportUnread > 0 && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0"
                          style={{ background: '#FFF100', color: '#111111' }}
                        >
                          {supportUnread > 9 ? '9+' : supportUnread}
                        </span>
                      )}
                      <ArrowRight size={14} className="shrink-0" style={{ color: 'rgba(255,255,255,0.4)' }} />
                    </Link>
                    {renderNotificationList()}
                  </div>
                )}
              </div>

              <div className="relative" ref={dropdownRef}>
                <button
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-2 rounded-lg px-2 py-2 transition-colors duration-200 min-h-[48px]"
                  aria-label="Account menu"
                >
                  <Avatar
                    src={avatarSrc}
                    name={displayName}
                    size={36}
                    background="#001E7A"
                    loading="eager"
                  />
                </button>

                {dropdownOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl shadow-card-lg py-2 animate-fade-in"
                    style={{ background: '#001E7A', border: '1px solid rgba(255,255,255,0.12)' }}>
                    <div className="px-4 py-2 border-b border-white/10">
                      <p className="text-sm font-heading font-bold text-white truncate">{displayName}</p>
                      <p className="text-xs truncate" style={{ color: 'rgba(255,255,255,0.5)' }}>{currentUser.email}</p>
                    </div>

                    <Link to="/orders" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                      <ShoppingBag size={16} />
                      My Orders
                    </Link>
                    <Link to="/inbox" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                      <Inbox size={16} />
                      Messages from eHub
                      {supportUnread > 0 && (
                        <span className="ml-auto"><Badge count={supportUnread} /></span>
                      )}
                    </Link>
                    <Link to="/account" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                      <User size={16} />
                      My Account
                    </Link>
                    <Link to="/saved" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                      <Bookmark size={16} />
                      Favourites
                    </Link>
                    <Link to="/friday-drops" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                      <Flame size={16} style={{ color: dropLive ? '#C8102E' : undefined }} />
                      Friday Drops
                    </Link>

                    {userProfile?.sellerApproved && (
                      <>
                        <Link to="/transfer-room?tab=orders" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                          <Store size={16} />
                          My Sales
                          <span className="ml-auto"><Badge count={actionOrders} /></span>
                        </Link>
                        <Link to="/transfer-room" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                          <Shield size={16} />
                          Transfer Room
                        </Link>
                      </>
                    )}

                    {!userProfile?.sellerApproved && (
                      <Link to="/apply-seller" className="flex items-center gap-3 px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                        <Shield size={16} />
                        Become a Seller
                      </Link>
                    )}

                    {isAdmin && (
                      <Link to={ADMIN_ROUTE} className="flex items-center gap-3 px-4 py-2.5 text-xs font-heading font-bold uppercase tracking-wider text-white/50 hover:text-white hover:bg-white/10 transition-colors">
                        Admin Panel
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => { setDropdownOpen(false); setFeedbackOpen(true); }}
                      className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors text-left"
                    >
                      <MessageCircle size={16} />
                      Send Feedback
                    </button>

                    {isMarketplaceAdmin && (
                      <Link
                        to="/marketplace-admin/dashboard"
                        className="flex items-center gap-3 px-4 py-2.5 text-xs font-heading font-bold uppercase tracking-wider text-white/50 hover:text-white hover:bg-white/10 transition-colors"
                      >
                        <Settings size={16} />
                        Control Centre
                      </Link>
                    )}

                    <div className="border-t border-white/10 mt-1 pt-1">
                      <button onClick={handleLogout} className="flex items-center gap-3 w-full px-4 py-2.5 text-sm transition-colors hover:bg-white/10"
                        style={{ color: '#C8102E' }}>
                        <LogOut size={16} />
                        Logout
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <button
          onClick={openDrawer}
          className="md:hidden flex flex-col justify-center items-center w-11 h-11 rounded-lg hover:bg-white/10 transition-colors"
          aria-label="Open menu"
        >
          {drawerOpen ? <X size={24} className="text-white" /> : <Menu size={24} className="text-white" />}
        </button>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-[9998] bg-black/60" onClick={closeDrawer} />
      )}

      <div
        className={`fixed top-0 left-0 h-full w-[75vw] max-w-[320px] z-[9999] flex flex-col overflow-y-auto transform transition-transform duration-300 ease-out ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ background: '#001E7A', borderRight: '3px solid #FFF100' }}
      >
        <div style={{ background: '#003BFF', padding: '24px 20px 20px', borderBottom: '1px solid rgba(255,255,255,0.15)' }}>
          <div className="flex items-center justify-between mb-3">
            <img src="/logo.png" alt="eFootball Hub Kenya" className="h-8 w-auto" />
            <button onClick={closeDrawer} className="flex items-center justify-center w-11 h-11 shrink-0" aria-label="Close menu">
              <X size={24} className="text-white" />
            </button>
          </div>

          {currentUser && (
            <div className="flex items-center gap-3">
              <Avatar
                src={avatarSrc}
                name={displayName}
                size={40}
                background="#003BFF"
                className="border-2 border-white"
              />
              <div className="min-w-0">
                <p className="font-heading text-sm font-bold text-white truncate">{displayName}</p>
                <p className="text-xs truncate" style={{ color: 'rgba(255,255,255,0.6)' }}>{currentUser.email}</p>
              </div>
            </div>
          )}
        </div>

        <SectionLabel label="MENU" />
        <DrawerNavItem icon={<House size={18} />} label="Home" href="/" />
        <DrawerNavItem icon={<Search size={18} />} label="Browse Accounts" href="/browse" />
        <DrawerNavItem icon={<Flame size={18} />} label="Friday Drops" href="/friday-drops" />
        <DrawerNavItem icon={<HelpCircle size={18} />} label="How It Works" href="/how-it-works" />
        <DrawerNavItem icon={<MessageCircle size={18} />} label="FAQ" href="/faq" />
        <DrawerNavItem icon={<Info size={18} />} label="About" href="/about" />
        <button
          type="button"
          onClick={() => { closeDrawer(); setFeedbackOpen(true); }}
          className="flex items-center gap-3.5 mx-2 px-4 rounded-lg transition-colors min-h-[52px] text-white hover:bg-white/10 text-left"
        >
          <span style={{ fontSize: 18, width: 20, textAlign: 'center', flexShrink: 0 }}><MessageCircle size={18} /></span>
          <span className="font-heading text-sm font-bold uppercase tracking-wide flex-1">Send Feedback</span>
        </button>

        {currentUser && (
          <>
            <div className="mx-5 mt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.1)' }} />
            <SectionLabel label="MY ACCOUNT" />
            <DrawerNavItem icon={<Package size={18} />} label="My Orders" href="/orders" />
            <DrawerNavItem icon={<Inbox size={18} />} label="Messages from eHub" href="/inbox" badge={supportUnread} />
            <DrawerNavItem icon={<User size={18} />} label="My Account" href="/account" />
            <DrawerNavItem icon={<Bookmark size={18} />} label="Favourites" href="/saved" />
            <button
              type="button"
              onClick={() => { closeDrawer(); setNotifOpen(true); }}
              className="flex items-center gap-3.5 mx-2 px-4 rounded-lg transition-colors min-h-[52px] text-white hover:bg-white/10 text-left"
            >
              <span style={{ fontSize: 18, width: 20, textAlign: 'center', flexShrink: 0 }}><Bell size={18} /></span>
              <span className="font-heading text-sm font-bold uppercase tracking-wide flex-1">Notifications</span>
              {unreadCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: '#FFF100', color: '#111' }}>{unreadCount}</span>
              )}
            </button>
            {isMarketplaceAdmin && (
              <DrawerNavItem icon={<Settings size={18} />} label="Control Centre" href="/marketplace-admin/dashboard" />
            )}
          </>
        )}

        {userProfile?.sellerApproved && (
          <>
            <div className="mx-5 mt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.1)' }} />
            <SectionLabel label="SELLER" />
            <DrawerNavItem icon={<Store size={18} />} label="My Sales" href="/transfer-room?tab=orders" badge={actionOrders} />
            <DrawerNavItem icon={<LayoutGrid size={18} />} label="Transfer Room" href="/transfer-room" />
            <DrawerNavItem icon={<Plus size={18} />} label="New Listing" href="/transfer-room/new" />
            <DrawerNavItem icon={<BarChart3 size={18} />} label="My Earnings" href="/transfer-room?tab=earnings" />
            <DrawerNavItem icon={<Flame size={18} />} label="Friday Drops" href="/transfer-room?tab=fridayDrops" />
          </>
        )}

        {currentUser && !userProfile?.sellerApproved && (
          <div className="mx-3 my-4 rounded-xl p-4" style={{ background: 'rgba(255,241,0,0.12)', border: '1px solid rgba(255,241,0,0.4)' }}>
            <p className="font-heading text-sm font-extrabold mb-1" style={{ color: '#FFF100' }}>BECOME A SELLER</p>
            <p className="text-xs mb-3" style={{ color: 'rgba(255,255,255,0.7)' }}>
              Apply to list your eFootball accounts and earn via M-Pesa.
            </p>
            <Link
              to="/apply-seller"
              onClick={closeDrawer}
              className="flex items-center justify-center w-full h-10 rounded-xl font-heading text-sm font-bold transition-colors"
              style={{ background: '#FFF100', color: '#111111' }}
            >
              APPLY NOW <ArrowRight size={14} />
            </Link>
          </div>
        )}

        {isAdmin && (
          <>
            <div className="mx-5 mt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.1)' }} />
            <SectionLabel label="ADMIN" color="#C8102E" />
            <DrawerNavItem icon={<Settings size={18} />} label="Command Center" href={ADMIN_ROUTE} activeColor="#C8102E" />
            <DrawerNavItem icon={<Clipboard size={18} />} label="Applications" href={`${ADMIN_ROUTE}/applications`} activeColor="#C8102E" />
            <DrawerNavItem icon={<Users size={18} />} label="Manage Sellers" href={`${ADMIN_ROUTE}/sellers`} activeColor="#C8102E" />
            <DrawerNavItem icon={<AlertTriangle size={18} />} label="Disputes" href={`${ADMIN_ROUTE}/disputes`} activeColor="#C8102E" />
          </>
        )}

        <div className="mt-auto px-5 py-4" style={{ borderTop: '1px solid rgba(255,255,255,0.1)' }}>
          {currentUser ? (
            <button
              onClick={handleLogout}
              className="flex items-center justify-center gap-2 w-full h-12 rounded-xl font-heading text-sm font-bold uppercase transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.3)', color: '#FFFFFF', background: 'transparent' }}
            >
              <span><DoorOpen size={18} /></span> Logout
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              <Link
                to="/login"
                onClick={closeDrawer}
                className="flex items-center justify-center w-full h-12 rounded-xl font-heading text-sm font-bold uppercase transition-colors"
                style={{ border: '1px solid #FFFFFF', color: '#FFFFFF' }}
              >
                Login
              </Link>
              <Link
                to="/register"
                onClick={closeDrawer}
                className="flex items-center justify-center w-full h-12 rounded-xl font-heading text-sm font-bold uppercase transition-colors"
                style={{ background: '#FFF100', color: '#111111' }}
              >
                Create Account
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Mobile notifications sheet — the drawer item opens this on phones */}
      {notifOpen && currentUser && (
        <div className="md:hidden fixed inset-0 z-[10000] flex items-end">
          <div className="absolute inset-0 bg-black/60" onClick={() => setNotifOpen(false)} />
          <div
            className="relative w-full max-h-[80vh] rounded-t-3xl flex flex-col overflow-hidden animate-fade-in"
            style={{ background: '#001E7A', borderTop: '3px solid #FFF100' }}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
              <p className="text-sm font-heading font-bold text-white">NOTIFICATIONS</p>
              <div className="flex items-center gap-3">
                {unreadCount > 0 && (
                  <button onClick={markAllAsRead} className="text-xs font-medium" style={{ color: '#FFF100' }}>
                    Mark all as read
                  </button>
                )}
                <button
                  onClick={() => setNotifOpen(false)}
                  className="p-1 rounded-lg text-white/70 hover:text-white"
                  aria-label="Close notifications"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <Link
              to="/inbox"
              onClick={() => setNotifOpen(false)}
              className="flex items-center gap-3 px-4 py-3 border-b border-white/10 hover:bg-white/10 transition-colors shrink-0"
            >
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: 'rgba(255,241,0,0.14)', color: '#FFF100' }}
              >
                <Inbox size={16} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-white">Messages from eHub</span>
                <span className="block text-[11px]" style={{ color: 'rgba(255,255,255,0.6)' }}>
                  Support updates about your orders and account
                </span>
              </span>
              {supportUnread > 0 && (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0"
                  style={{ background: '#FFF100', color: '#111111' }}
                >
                  {supportUnread > 9 ? '9+' : supportUnread}
                </span>
              )}
              <ArrowRight size={14} className="shrink-0" style={{ color: 'rgba(255,255,255,0.4)' }} />
            </Link>
            <div className="overflow-y-auto py-1">
              {renderNotificationList()}
            </div>
          </div>
        </div>
      )}

      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
    </nav>
  );
}
