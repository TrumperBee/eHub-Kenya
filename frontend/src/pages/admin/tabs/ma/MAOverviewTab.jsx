import { useState, useEffect } from 'react';
import { formatKES } from '../../../../utils/formatters';

function StatCard({ label, value, trend, trendLabel, icon, loading }) {
  const trendColor = trend > 0 ? '#16A34A' : trend < 0 ? '#C8102E' : '#6B7280';
  const trendIcon = trend > 0 ? '↑' : trend < 0 ? '↓' : '→';

  if (loading) {
    return (
      <div className="bg-[#001E7A] rounded-2xl p-5 animate-pulse" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="h-4 w-24 bg-white/10 rounded mb-3" />
        <div className="h-8 w-32 bg-white/10 rounded" />
        <div className="h-4 w-20 bg-white/10 rounded mt-2" />
      </div>
    );
  }

  return (
    <div className="bg-[#001E7A] rounded-2xl p-5" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">{label}</p>
          <p className="font-heading text-2xl lg:text-3xl font-bold text-white mt-1 truncate">{value}</p>
          <div className="flex items-center gap-1.5 mt-2">
            <span className="text-[11px] font-bold" style={{ color: trendColor }}>{trendIcon} {Math.abs(trend)}%</span>
            <span className="text-[11px] text-white/40">{trendLabel}</span>
          </div>
        </div>
        <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'rgba(0,59,255,0.2)' }}>
          {icon}
        </div>
      </div>
    </div>
  );
}

function ActivityItem({ item }) {
  const iconColors = {
    dispute: '#F97316',
    paid: '#16A34A',
    completed: '#003BFF',
    credentials: '#7C3AED',
    create: '#6B7280',
    seller_application: '#D4AF37',
  };

  const bgColors = {
    dispute: 'rgba(249,115,22,0.15)',
    paid: 'rgba(22,163,74,0.15)',
    completed: 'rgba(0,59,255,0.15)',
    credentials: 'rgba(124,58,237,0.15)',
    create: 'rgba(107,114,128,0.15)',
    seller_application: 'rgba(212,175,55,0.15)',
  };

  return (
    <button className="w-full p-4 rounded-xl text-left transition-colors hover:bg-white/5 flex items-start gap-3" style={{ background: bgColors[item.type] || 'transparent', border: '1px solid rgba(255,255,255,0.05)' }}>
      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-lg" style={{ background: bgColors[item.type] || 'rgba(255,255,255,0.05)' }}>
        {item.icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-white">{item.message}</p>
        <p className="text-[11px] text-white/40 mt-0.5">{item.relativeTime}</p>
      </div>
    </button>
  );
}

function PlatformHealthItem({ label, value, icon }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)' }}>
      <div className="w-8 h-8 rounded-lg flex items-center justify-center text-lg shrink-0" style={{ background: 'rgba(0,59,255,0.15)' }}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">{label}</p>
        <p className="font-heading text-lg font-bold text-white">{value}</p>
      </div>
    </div>
  );
}

export default function OverviewTab({ data, loading, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await onRefresh();
    setRefreshing(false);
  };

  if (!data && loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <StatCard key={i} loading={true} />
          ))}
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-14 bg-white/5 rounded-xl" style={{ border: '1px solid rgba(255,255,255,0.05)' }} />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-20 bg-white/5 rounded-xl" style={{ border: '1px solid rgba(255,255,255,0.05)' }} />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white/5 rounded-2xl p-8 text-center" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
        <p className="text-white/50">Failed to load overview data</p>
        <button onClick={handleRefresh} className="mt-4 btn-primary inline-flex">Retry</button>
      </div>
    );
  }

  const kpis = data.kpis || {};
  const activity = data.activity || [];
  const health = data.platformHealth || {};

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Revenue"
          value={formatKES(kpis.totalRevenue || 0)}
          trend={kpis.revenueTrend || 0}
          trendLabel="vs yesterday"
          icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/></svg>}
          loading={loading}
        />
        <StatCard
          label="Platform Fees Earned"
          value={formatKES(kpis.platformFeesEarned || 0)}
          trend={kpis.feesTrend || 0}
          trendLabel="vs yesterday"
          icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>}
          loading={loading}
        />
        <StatCard
          label="Orders Today"
          value={kpis.ordersToday || 0}
          trend={kpis.ordersTrend || 0}
          trendLabel="vs yesterday"
          icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>}
          loading={loading}
        />
        <StatCard
          label="Pending Approvals"
          value={kpis.pendingApprovals || 0}
          trend={kpis.approvalsTrend || 0}
          trendLabel="new applications"
          icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>}
          loading={loading}
        />
      </div>

      {/* Recent Activity Feed */}
      <div className="bg-white/5 rounded-2xl" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="p-4 border-b flex items-center justify-between" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <h3 className="font-heading text-base font-bold">Recent Activity</h3>
          <button onClick={handleRefresh} disabled={refreshing} className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-60" style={{ background: 'rgba(255,255,255,0.05)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={refreshing ? 'animate-spin' : ''}><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
          </button>
        </div>
        <div className="p-4 space-y-2 max-h-[400px] overflow-y-auto">
          {activity.length === 0 ? (
            <div className="text-center py-8 text-white/40">
              <p>No recent activity</p>
            </div>
          ) : (
            activity.map((item, i) => (
              <ActivityItem key={i} item={item} />
            ))
          )}
        </div>
      </div>

      {/* Platform Health Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <PlatformHealthItem
          label="Active Listings"
          value={health.activeListings || 0}
          icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>}
        />
        <PlatformHealthItem
          label="Total Users"
          value={health.totalUsers || 0}
          icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#003BFF" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>}
        />
        <PlatformHealthItem
          label="Suspended Sellers"
          value={health.suspendedSellers || 0}
          icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#C8102E" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>}
        />
      </div>
    </div>
  );
}