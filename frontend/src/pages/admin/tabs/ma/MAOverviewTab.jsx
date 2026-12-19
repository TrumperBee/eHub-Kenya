import { useState } from 'react';
import { formatKES } from '../../../../utils/formatters';
import { EmptyState, ErrorState, Icon, Skeleton, T, timeAgo } from '../../components/MAUI';
import MAChartsSection, { MAChartsSkeleton } from '../../components/MACharts';
import NeedsAttentionList from '../../components/NeedsAttentionList';

function TrendLine({ trend = 0, label = 'vs yesterday' }) {
  const up = trend > 0;
  const down = trend < 0;
  const color = up ? '#4ADE80' : down ? '#F87171' : 'rgba(255,255,255,0.4)';
  return (
    <div className="flex items-center gap-1.5 mt-2.5">
      <Icon name={up ? 'arrowUp' : down ? 'arrowDown' : 'arrowRight'} size={13} style={{ color }} />
      <span className="text-[11px] font-bold" style={{ color }}>
        {Math.abs(trend)}%
      </span>
      <span className="text-[11px]" style={{ color: T.muted }}>{label}</span>
    </div>
  );
}

function StatCard({ label, value, trend, trendLabel, icon, loading }) {
  if (loading) {
    return (
      <div
        className="rounded-xl"
        style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 20 }}
      >
        <div className="flex items-start justify-between">
          <Skeleton style={{ width: 92, height: 10 }} />
          <Skeleton style={{ width: 32, height: 32, borderRadius: 9 }} />
        </div>
        <Skeleton className="mt-4" style={{ width: '70%', height: 30 }} />
        <Skeleton className="mt-3" style={{ width: 96, height: 10 }} />
      </div>
    );
  }

  return (
    <div
      className="rounded-xl"
      style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 12, padding: 20 }}
    >
      <div className="flex items-start justify-between gap-2">
        <p
          className="text-[10px] font-bold uppercase tracking-[0.14em] leading-snug"
          style={{ color: 'rgba(255,255,255,0.5)' }}
        >
          {label}
        </p>
        <span
          className="flex items-center justify-center shrink-0"
          style={{ width: 32, height: 32, borderRadius: 9, background: 'rgba(0,59,255,0.2)', color: '#8FB0FF' }}
        >
          {icon}
        </span>
      </div>
      <p
        className="font-bold text-white truncate"
        style={{ fontSize: 'clamp(1.25rem, 4.6vw, 2rem)', lineHeight: 1.15, marginTop: 8, whiteSpace: 'nowrap' }}
      >
        {value}
      </p>
      <TrendLine trend={trend} label={trendLabel} />
    </div>
  );
}

const ACTIVITY_META = {
  seller_application: { icon: 'userPlus', color: '#60A5FA', bg: 'rgba(96,165,250,0.16)', tab: 'sellers' },
  completed: { icon: 'check', color: '#4ADE80', bg: 'rgba(22,163,74,0.16)', tab: 'orders' },
  dispute: { icon: 'alert', color: '#FB923C', bg: 'rgba(249,115,22,0.16)', tab: 'orders' },
  paid: { icon: 'currency', color: '#60A5FA', bg: 'rgba(0,59,255,0.18)', tab: 'payouts' },
  credentials: { icon: 'shield', color: '#C4B5FD', bg: 'rgba(167,139,250,0.16)', tab: 'orders' },
  created: { icon: 'clock', color: 'rgba(255,255,255,0.55)', bg: 'rgba(255,255,255,0.08)', tab: 'orders' },
  create: { icon: 'clock', color: 'rgba(255,255,255,0.55)', bg: 'rgba(255,255,255,0.08)', tab: 'orders' },
};

function cleanMessage(message = '') {
  return message
    .replace(/[\u2600-\u27BF]|\uFE0F|[\u{1F000}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function ActivityItem({ item, onNavigate }) {
  const meta = ACTIVITY_META[item.type] || {
    icon: 'bell',
    color: '#8FB0FF',
    bg: 'rgba(0,59,255,0.15)',
    tab: 'overview',
  };

  return (
    <button
      type="button"
      onClick={() => onNavigate?.(meta.tab)}
      className="w-full text-left transition-colors hover:brightness-110"
      style={{
        background: T.card,
        border: `1px solid ${T.borderSoft}`,
        borderRadius: 8,
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
      }}
    >
      <span
        className="flex items-center justify-center shrink-0"
        style={{ width: 26, height: 26, borderRadius: '50%', background: meta.bg, color: meta.color }}
      >
        <Icon name={meta.icon} size={14} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-white leading-snug" style={{ fontSize: '0.9rem' }}>
          {cleanMessage(item.message)}
        </span>
        <span className="block mt-0.5" style={{ fontSize: '0.75rem', color: T.muted }}>
          {item.relativeTime || timeAgo(item.time)}
        </span>
      </span>
      <Icon name="chevronRight" size={14} className="mt-1 shrink-0" style={{ color: 'rgba(255,255,255,0.25)' }} />
    </button>
  );
}

function HealthItem({ label, value, icon, color }) {
  return (
    <div
      className="flex items-center gap-3"
      style={{ background: T.card, border: `1px solid ${T.borderSoft}`, borderRadius: 10, padding: '12px 14px' }}
    >
      <span
        className="flex items-center justify-center shrink-0"
        style={{ width: 32, height: 32, borderRadius: 9, background: `${color}22`, color }}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: T.muted }}>{label}</p>
        <p className="font-bold text-white leading-tight" style={{ fontSize: '1.05rem' }}>{value}</p>
      </div>
    </div>
  );
}

export default function OverviewTab({ data, loading, error, onRefresh, onNavigate, onOpenOrder }) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <StatCard key={i} loading />
          ))}
        </div>
        <MAChartsSkeleton />
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} style={{ height: 54, borderRadius: 8 }} />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} style={{ height: 58, borderRadius: 10 }} />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return <ErrorState message={error} onRetry={onRefresh} />;
  }

  if (!data) {
    return (
      <EmptyState
        icon="inbox"
        title="No overview data"
        description="The dashboard summary is not available right now."
        actionLabel="Refresh"
        onAction={onRefresh}
      />
    );
  }

  const kpis = data.kpis || {};
  const activity = data.activity || [];
  const health = data.platformHealth || {};

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: T.muted }}>
            Marketplace performance
          </p>
          <h2 className="text-base md:text-lg font-bold mt-0.5">Today at a glance</h2>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-opacity disabled:opacity-60"
          style={{ background: 'rgba(255,255,255,0.06)', border: `1px solid ${T.border}`, color: T.secondary }}
        >
          <Icon name="refresh" size={14} className={refreshing ? 'ma-spin' : ''} />
          <span className="hidden md:inline">{refreshing ? 'Refreshing' : 'Refresh'}</span>
        </button>
      </div>

      {error && (
        <div
          className="rounded-lg px-3 py-2 text-xs"
          style={{ background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.3)', color: '#FCA5A5' }}
        >
          {error}
        </div>
      )}

      <NeedsAttentionList
        items={Array.isArray(data.needsAttention) ? data.needsAttention : []}
        theme="dark"
        onOpen={(order) => {
          if (onOpenOrder) onOpenOrder(order);
          else onNavigate?.('orders');
        }}
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <StatCard
          label="Total Revenue"
          value={formatKES(kpis.totalRevenue || 0)}
          trend={kpis.revenueTrend || 0}
          trendLabel="vs yesterday"
          icon={<Icon name="currency" size={17} />}
        />
        <StatCard
          label="Platform Fees"
          value={formatKES(kpis.platformFeesEarned || 0)}
          trend={kpis.feesTrend || 0}
          trendLabel="vs yesterday"
          icon={<Icon name="wallet" size={17} />}
        />
        <StatCard
          label="Orders Today"
          value={kpis.ordersToday || 0}
          trend={kpis.ordersTrend || 0}
          trendLabel="vs yesterday"
          icon={<Icon name="cart" size={17} />}
        />
        <StatCard
          label="Pending Approvals"
          value={kpis.pendingApprovals || 0}
          trend={kpis.approvalsTrend || 0}
          trendLabel="new applications"
          icon={<Icon name="userPlus" size={17} />}
        />
      </div>

      <MAChartsSection analytics={data.analytics} />

      <section>
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-sm font-bold">Recent Activity</h3>
          <span className="text-[11px]" style={{ color: T.muted }}>Tap an item to open it</span>
        </div>
        <div className="space-y-2">
          {activity.length === 0 ? (
            <EmptyState
              icon="inbox"
              title="No recent activity"
              description="Orders, payouts and seller applications will appear here as they happen."
              actionLabel="Refresh"
              onAction={handleRefresh}
            />
          ) : (
            activity.map((item, index) => (
              <ActivityItem key={`${item.type}-${item.time}-${index}`} item={item} onNavigate={onNavigate} />
            ))
          )}
        </div>
      </section>

      <section>
        <h3 className="text-sm font-bold mb-2.5">Platform Health</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <HealthItem
            label="Active Listings"
            value={health.activeListings || 0}
            color="#60A5FA"
            icon={<Icon name="package" size={16} />}
          />
          <HealthItem
            label="Total Users"
            value={health.totalUsers || 0}
            color="#4ADE80"
            icon={<Icon name="users" size={16} />}
          />
          <HealthItem
            label="Suspended Sellers"
            value={health.suspendedSellers || 0}
            color="#F87171"
            icon={<Icon name="shield" size={16} />}
          />
        </div>
      </section>
    </div>
  );
}
