import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { collection, addDoc, serverTimestamp, doc, getDoc } from 'firebase/firestore';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { FridayDropProvider } from './context/FridayDropContext';
import { MAProvider } from './context/MarketplaceAdminContext';
import { ADMIN_ROUTE } from './utils/constants';
import { useAuth } from './context/AuthContext';
import { db } from './services/firebase';
import { getEATDay, getEATYear, getWeekNumber, isDropLive } from './utils/fridayUtils';

import Navbar from './components/common/Navbar';
import Footer from './components/common/Footer';
import BottomNav from './components/common/BottomNav';
import NoIndexMeta from './components/common/NoIndexMeta';

import ProtectedRoute from './components/common/ProtectedRoute';
import SellerRoute from './components/common/SellerRoute';
import AdminRoute from './components/common/AdminRoute';

import HomePage from './pages/public/HomePage';
import BrowsePage from './pages/public/BrowsePage';
import ListingDetailPage from './pages/public/ListingDetailPage';
import HowItWorksPage from './pages/public/HowItWorksPage';
import FAQPage from './pages/public/FAQPage';
import AboutPage from './pages/public/AboutPage';
import LoginPage from './pages/public/LoginPage';
import RegisterPage from './pages/public/RegisterPage';
import ForgotPasswordPage from './pages/public/ForgotPasswordPage';
import ResetPasswordPage from './pages/public/ResetPasswordPage';
import SellerPublicProfilePage from './pages/public/SellerPublicProfilePage';
import SetupUsernamePage from './pages/public/SetupUsernamePage';
import FridayDropsPage from './pages/public/FridayDropsPage';
import PaymentFailedPage from './pages/public/PaymentFailedPage';
import MaintenancePage from './pages/public/MaintenancePage';
import NotFoundPage from './pages/public/NotFoundPage';

import BuyerDashboardPage from './pages/buyer/BuyerDashboardPage';
import MyOrdersPage from './pages/buyer/MyOrdersPage';
import OrderDetailPage from './pages/buyer/OrderDetailPage';
import AccountPage from './pages/buyer/AccountPage';
import InboxPage from './pages/buyer/InboxPage';
import SavedListingsPage from './pages/buyer/SavedListingsPage';

import TransferRoomPage from './pages/seller/TransferRoomPage';
import CreateListingPage from './pages/seller/CreateListingPage';
import EditListingPage from './pages/seller/EditListingPage';


import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminApplicationsPage from './pages/admin/AdminApplicationsPage';
import AdminSellersPage from './pages/admin/AdminSellersPage';
import AdminListingsPage from './pages/admin/AdminListingsPage';
import AdminOrdersPage from './pages/admin/AdminOrdersPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminDisputesPage from './pages/admin/AdminDisputesPage';
import AdminFridayDropsPage from './pages/admin/AdminFridayDropsPage';

import MALoginPage from './pages/admin/MALoginPage';
import MADashboardPage from './pages/admin/MADashboardPage';
import MarketplaceAdminLayout from './components/admin/MarketplaceAdminLayout';

import SellerApplicationPage from './pages/SellerApplicationPage';
import PushPermissionBanner from './components/notifications/PushPermissionBanner';
import { isMaintenanceExemptPath, normalizeMaintenanceDoc } from './utils/maintenance';

// Renders the maintenance page for every route except the login page and the
// super admin console (see isMaintenanceExemptPath). While the very first
// snapshot is in flight the app renders nothing at all: the page background
// (white, from index.css) shows through, so there is no coloured flash.
function MaintenanceGate({ maintenance, children }) {
  const location = useLocation();
  if (isMaintenanceExemptPath(location.pathname)) return children;
  if (!maintenance.checked) return null;
  if (maintenance.enabled) return <MaintenancePage message={maintenance.message} />;
  return children;
}

function PageLayout({ children }) {
  const { currentUser } = useAuth();
  return (
    <>
      <Navbar />
      <main className={`w-full max-w-screen overflow-x-hidden min-h-screen animate-fade-in ${currentUser ? 'pb-20 md:pb-0' : ''}`}>{children}</main>
      <Footer />
      {currentUser && <BottomNav />}
    </>
  );
}

/** Private account/seller/admin pages: wrapped in the normal layout plus noindex. */
function NoIndexPageLayout({ children }) {
  return (
    <>
      <NoIndexMeta />
      <PageLayout>{children}</PageLayout>
    </>
  );
}

function PrivatePageLayout({ children }) {
  return <NoIndexPageLayout>{children}</NoIndexPageLayout>;
}

/** Private pages that render their own shell (auth/setup/marketplace admin). */
function NoIndexOnly({ children }) {
  return (
    <>
      <NoIndexMeta />
      {children}
    </>
  );
}

function AppContent() {
  const { currentUser, userProfile } = useAuth();
  const [maintenanceChecked, setMaintenanceChecked] = useState(false);
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
  );

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const handleChange = (event) => setIsDesktop(event.matches);
    media.addEventListener?.('change', handleChange);
    return () => media.removeEventListener?.('change', handleChange);
  }, []);

  // Maintenance flag. Read once with getDoc and polled occasionally instead of
  // held open with onSnapshot: public pages (especially /browse) should not
  // keep a long-lived Firestore listen stream open for crawlers. Failures fail
  // open so a settings read can never take the marketplace down on its own. A
  // 3s fallback also fails open if the first read never arrives.
  useEffect(() => {
    let active = true;
    let intervalId = null;
    const fallback = setTimeout(() => {
      if (!active) return;
      setMaintenanceChecked(true);
      setMaintenanceEnabled(false);
    }, 3000);

    const readMaintenance = async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'maintenanceMode'));
        if (!active) return;
        const state = normalizeMaintenanceDoc(snap.exists() ? snap.data() : null);
        setMaintenanceEnabled(state.enabled);
        setMaintenanceMessage(state.message);
      } catch (err) {
        if (!active) return;
        console.error('Maintenance mode read error:', err?.code || err);
        setMaintenanceEnabled(false);
      } finally {
        if (active) {
          clearTimeout(fallback);
          setMaintenanceChecked(true);
        }
      }
    };

    readMaintenance();
    intervalId = setInterval(readMaintenance, 60000);

    return () => {
      active = false;
      clearTimeout(fallback);
      clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const now = new Date();
    const year = getEATYear(now);
    const weekNum = getWeekNumber(now);

    const trySend = async (key, payload) => {
      if (localStorage.getItem(key)) return;
      try {
        await addDoc(collection(db, 'notifications'), {
          ...payload,
          orderId: null,
          read: false,
          createdAt: serverTimestamp(),
        });
        localStorage.setItem(key, '1');
      } catch (err) {
        console.warn('Drop notification error:', err.code);
      }
    };

    const eatDay = getEATDay(now);

    if (eatDay === 4 && userProfile?.sellerApproved) {
      trySend(`drop_reminder_${year}_${weekNum}`, {
        userId: currentUser.uid,
        title: 'Friday Drops: Submit Deals!',
        message: 'Friday Drops go live tomorrow at 12:00 AM EAT. Discount one of your listings now.',
        type: 'drop',
        link: '/transfer-room',
      });
    }

    if (eatDay === 5 && isDropLive(now)) {
      trySend(`drop_alert_${year}_${weekNum}`, {
        userId: currentUser.uid,
        title: 'Friday Drops Are Live!',
        message: 'This week\u2019s discounts are unlocked. Grab discounted accounts before they sell out.',
        type: 'drop',
        link: '/friday-drops',
      });
    }
  }, [currentUser, userProfile?.sellerApproved]);

  return (
    <>
        <BrowserRouter>
          <Toaster
            position={isDesktop ? 'bottom-right' : 'top-center'}
            gutter={10}
            containerStyle={isDesktop ? { bottom: 24, right: 24 } : { top: 66 }}
            toastOptions={{
              duration: 3000,
              style: {
                background: '#001E7A',
                color: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid rgba(255,255,255,0.12)',
                fontFamily: 'Inter, sans-serif',
                fontSize: '13px',
                maxWidth: '360px',
              },
              success: {
                duration: 3000,
                style: {
                  background: '#16a34a',
                  color: '#FFFFFF',
                  borderRadius: '12px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: '13px',
                },
              },
              error: {
                duration: 3000,
                style: {
                  background: '#dc2626',
                  color: '#FFFFFF',
                  borderRadius: '12px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: '13px',
                },
              },
            }}
          />
          <MaintenanceGate
            maintenance={{
              checked: maintenanceChecked,
              enabled: maintenanceEnabled,
              message: maintenanceMessage,
            }}
          >
            <Routes>
            <Route path="/login" element={<NoIndexOnly><LoginPage /></NoIndexOnly>} />
            <Route path="/register" element={<NoIndexOnly><RegisterPage /></NoIndexOnly>} />
            <Route path="/forgot-password" element={<NoIndexOnly><ForgotPasswordPage /></NoIndexOnly>} />
            <Route path="/reset-password" element={<NoIndexOnly><ResetPasswordPage /></NoIndexOnly>} />

            <Route path="/" element={<PageLayout><HomePage /></PageLayout>} />
            <Route path="/browse" element={<PageLayout><BrowsePage /></PageLayout>} />
            <Route path="/friday-drops" element={<PageLayout><FridayDropsPage /></PageLayout>} />
            <Route path="/listing/:id" element={<PageLayout><ListingDetailPage /></PageLayout>} />
            <Route path="/how-it-works" element={<PageLayout><HowItWorksPage /></PageLayout>} />
            <Route path="/faq" element={<PageLayout><FAQPage /></PageLayout>} />
            <Route path="/about" element={<PageLayout><AboutPage /></PageLayout>} />
            <Route path="/seller/:sellerId" element={<PageLayout><SellerPublicProfilePage /></PageLayout>} />
            <Route path="/payment-failed" element={<NoIndexPageLayout><PaymentFailedPage /></NoIndexPageLayout>} />
            <Route path="/payment-cancelled" element={<NoIndexPageLayout><PaymentFailedPage /></NoIndexPageLayout>} />

            <Route path="/setup-username" element={
              <NoIndexOnly><ProtectedRoute><SetupUsernamePage /></ProtectedRoute></NoIndexOnly>
            } />

            <Route path="/apply-seller" element={
              <PrivatePageLayout><ProtectedRoute><SellerApplicationPage /></ProtectedRoute></PrivatePageLayout>
            } />

            <Route path="/dashboard" element={
              <PrivatePageLayout><ProtectedRoute><BuyerDashboardPage /></ProtectedRoute></PrivatePageLayout>
            } />
            <Route path="/orders" element={
              <PrivatePageLayout><ProtectedRoute><MyOrdersPage /></ProtectedRoute></PrivatePageLayout>
            } />
            <Route path="/orders/:id" element={
              <PrivatePageLayout><ProtectedRoute><OrderDetailPage /></ProtectedRoute></PrivatePageLayout>
            } />
            <Route path="/account" element={
              <PrivatePageLayout><ProtectedRoute><AccountPage /></ProtectedRoute></PrivatePageLayout>
            } />
            <Route path="/inbox" element={
              <PrivatePageLayout><ProtectedRoute><InboxPage /></ProtectedRoute></PrivatePageLayout>
            } />
            <Route path="/saved" element={
              <PrivatePageLayout><ProtectedRoute><SavedListingsPage /></ProtectedRoute></PrivatePageLayout>
            } />

            <Route path="/transfer-room" element={
              <PrivatePageLayout><SellerRoute><TransferRoomPage /></SellerRoute></PrivatePageLayout>
            } />
            <Route path="/transfer-room/new" element={
              <PrivatePageLayout><SellerRoute><CreateListingPage /></SellerRoute></PrivatePageLayout>
            } />
            <Route path="/transfer-room/edit/:id" element={
              <PrivatePageLayout><SellerRoute><EditListingPage /></SellerRoute></PrivatePageLayout>
            } />

            <Route path={ADMIN_ROUTE} element={
              <PrivatePageLayout><AdminRoute><AdminDashboardPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/applications`} element={
              <PrivatePageLayout><AdminRoute><AdminApplicationsPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/sellers`} element={
              <PrivatePageLayout><AdminRoute><AdminSellersPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/listings`} element={
              <PrivatePageLayout><AdminRoute><AdminListingsPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/orders`} element={
              <PrivatePageLayout><AdminRoute><AdminOrdersPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/friday-drops`} element={
              <PrivatePageLayout><AdminRoute><AdminFridayDropsPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/users`} element={
              <PrivatePageLayout><AdminRoute><AdminUsersPage /></AdminRoute></PrivatePageLayout>
            } />
            <Route path={`${ADMIN_ROUTE}/disputes`} element={
              <PrivatePageLayout><AdminRoute><AdminDisputesPage /></AdminRoute></PrivatePageLayout>
            } />

            <Route path="/marketplace-admin" element={
              <NoIndexOnly><MAProvider><MALoginPage /></MAProvider></NoIndexOnly>
            } />
            <Route element={
              <NoIndexOnly><MAProvider><MarketplaceAdminLayout /></MAProvider></NoIndexOnly>
            }>
              <Route path="/marketplace-admin/dashboard" element={<MADashboardPage />} />
              <Route path="/marketplace-admin/dashboard/*" element={<MADashboardPage />} />
            </Route>

            <Route path="*" element={<NoIndexPageLayout><NotFoundPage /></NoIndexPageLayout>} />
            </Routes>
            <PushPermissionBanner />
          </MaintenanceGate>
        </BrowserRouter>
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <FridayDropProvider>
          <AppContent />
        </FridayDropProvider>
      </NotificationProvider>
    </AuthProvider>
  );
}

export default App;
