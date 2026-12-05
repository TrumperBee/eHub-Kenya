import { Link, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { LayoutDashboard, Users, ShoppingCart, DollarSign, Menu, X, ChevronRight } from 'lucide-react';
import { useMA } from '../../context/MarketplaceAdminContext';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'sellers', label: 'Sellers', icon: Users },
  { id: 'orders', label: 'Orders', icon: ShoppingCart },
  { id: 'payouts', label: 'Payouts', icon: DollarSign },
];

export default function MALayout({ children }) {
  const location = useLocation();
  const { admin, logout } = useMA();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Determine active tab from URL
  const path = location.pathname.replace('/marketplace-admin', '') || '/overview';
  const activeTab = TABS.find((t) => `/${t.id}` === path)?.id || 'overview';

  const handleLogout = () => {
    logout();
    // Force redirect to login
    window.location.href = '/marketplace-admin';
  };

  return (
    <div className="min-h-screen bg-[#001450] text-white">
      {/* Mobile bottom navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 md:hidden bg-[#001E7A] border-t border-white/10">
        <div className="grid grid-cols-4">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <Link
                key={tab.id}
                to={`/marketplace-admin/${tab.id}`}
                className={`flex flex-col items-center justify-center py-2.5 px-2 transition-colors ${
                  isActive ? 'text-konami-blue' : 'text-gray-500'
                }`}
              >
                <Icon size={22} className="mb-1" />
                <span className="text-[10px] font-medium">{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="flex min-h-screen">
        {/* Desktop sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 w-[260px] transform transition-transform duration-300 bg-[#001E7A] border-r border-white/10 flex flex-col hidden lg:flex ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          style={{ height: '100vh' }}
        >
          {/* Sidebar header */}
          <div className="p-4 border-b border-white/10">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="font-heading text-lg font-bold text-konami-blue uppercase tracking-wider">
                  MA Portal
                </h1>
                <p className="text-[10px] text-gray-500 mt-0.5">Marketplace Admin</p>
              </div>
              <button
                onClick={() => setSidebarOpen(false)}
                className="lg:hidden p-1 text-gray-500 hover:text-white"
                aria-label="Close sidebar"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Navigation */}
          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <Link
                  key={tab.id}
                  to={`/marketplace-admin/${tab.id}`}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-konami-blue/10 text-konami-blue font-semibold'
                      : 'text-gray-400 hover:text-white hover:bg-gray-800'
                  }`}
                >
                  <Icon size={18} className="shrink-0" />
                  <span className="flex-1">{tab.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Admin info & logout */}
          <div className="p-3 border-t border-white/10">
            {admin && (
              <div className="mb-3 px-3">
                <p className="text-xs font-medium text-white">{admin.displayName}</p>
                <p className="text-[10px] text-gray-500">@{admin.username}</p>
              </div>
            )}
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-gray-400 hover:text-red-400 hover:bg-gray-800 transition-colors"
            >
              <LayoutDashboard size={18} className="rotate-180" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Mobile sidebar overlay */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Main content */}
        <main className="flex-1 min-w-0 lg:ml-0 pb-16 md:pb-0">
          {/* Mobile header with menu button */}
          <header className="lg:hidden sticky top-0 z-20 bg-[#001E7A] border-b border-white/10 px-4 py-3">
            <div className="flex items-center justify-between">
              <button
                onClick={() => setSidebarOpen(true)}
                className="p-1 text-gray-400 hover:text-white"
                aria-label="Open menu"
              >
                <Menu size={24} />
              </button>
              <h1 className="font-heading text-base font-bold text-white truncate mx-8">
                {TABS.find((t) => t.id === activeTab)?.label || 'Dashboard'}
              </h1>
              <div className="w-10" />
            </div>
          </header>

          <div className="p-4 md:p-6 lg:pt-0">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}