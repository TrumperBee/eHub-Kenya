import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { ChevronDown, ChevronRight, Download, Loader2, RefreshCw, ScrollText } from 'lucide-react';
import toast from 'react-hot-toast';
import { db } from '../../../services/firebase';

const PAGE_SIZE = 20;
const MAX_LOGS = 2000;

const ACTION_LABELS = {
  'seller.approved': 'Seller approved',
  'seller.declined': 'Seller declined',
  'seller.suspended': 'Seller suspended',
  'seller.reinstated': 'Seller reinstated',
  'listing.removed': 'Listing removed',
  'listing.flagged': 'Listing flagged',
  'dispute.ruledForBuyer': 'Ruled for buyer',
  'dispute.ruledForSeller': 'Ruled for seller',
  'payout.markedPaid': 'Payout marked paid',
  'admin.assigned': 'Admin assigned',
  'admin.revoked': 'Admin revoked',
};

function actionLabel(action) {
  return ACTION_LABELS[action] || action || 'Unknown action';
}

// Colour-coded by action family so a scan of the table instantly separates
// seller/listing/dispute/payout/admin activity.
function badgeStyle(action = '') {
  if (action.startsWith('seller.')) {
    return { background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' };
  }
  if (action === 'listing.removed') {
    return { background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' };
  }
  if (action === 'listing.flagged') {
    return { background: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A' };
  }
  if (action.startsWith('dispute.')) {
    return { background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE' };
  }
  if (action.startsWith('payout.')) {
    return { background: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0' };
  }
  if (action.startsWith('admin.')) {
    return { background: '#FFFBEB', color: '#92400E', border: '1px solid #FCD34D' };
  }
  return { background: '#F3F4F6', color: '#374151', border: '1px solid #E5E7EB' };
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTimestamp(value) {
  const date = toDate(value);
  if (!date) return 'Unknown time';
  return date.toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMetaValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildCsv(rows) {
  const header = [
    'Timestamp',
    'Actor Email',
    'Actor Role',
    'Action',
    'Target Type',
    'Target ID',
    'Target Description',
    'IP',
    'Metadata',
  ];
  const lines = [header.map(csvCell).join(',')];
  rows.forEach((row) => {
    lines.push(
      [
        formatTimestamp(row.timestamp),
        row.actorEmail || '',
        row.actorRole || '',
        row.action || '',
        row.targetType || '',
        row.targetId || '',
        row.targetDescription || '',
        row.ip || '',
        JSON.stringify(row.metadata || {}),
      ]
        .map(csvCell)
        .join(',')
    );
  });
  return lines.join('\r\n');
}

export default function AuditLogTab() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [actorFilter, setActorFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoadError('');
    try {
      const snap = await getDocs(
        query(collection(db, 'auditLogs'), orderBy('timestamp', 'desc'), limit(MAX_LOGS))
      );
      setLogs(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    } catch (err) {
      console.error('Audit log load error:', err);
      setLoadError('Could not load the audit log. Please refresh and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial audit log load
    loadLogs();
  }, [loadLogs]);

  const actorOptions = useMemo(() => {
    const seen = new Map();
    logs.forEach((log) => {
      const key = log.actorUid || log.actorEmail || 'unknown';
      if (!seen.has(key)) {
        seen.set(key, {
          value: key,
          label: log.actorEmail || log.actorUid || 'Unknown actor',
          role: log.actorRole || '',
        });
      }
    });
    return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [logs]);

  const actionOptions = useMemo(() => {
    const unique = Array.from(new Set(logs.map((log) => log.action).filter(Boolean)));
    return unique.sort((a, b) => actionLabel(a).localeCompare(actionLabel(b)));
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`) : null;

    return logs.filter((log) => {
      if (actorFilter !== 'all') {
        const key = log.actorUid || log.actorEmail || 'unknown';
        if (key !== actorFilter) return false;
      }
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;

      if (from || to) {
        const timestamp = toDate(log.timestamp);
        if (!timestamp) return false;
        if (from && timestamp < from) return false;
        if (to && timestamp > to) return false;
      }
      return true;
    });
  }, [logs, actorFilter, actionFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredLogs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const updateActor = (value) => {
    setActorFilter(value);
    setPage(1);
    setExpandedId(null);
  };
  const updateAction = (value) => {
    setActionFilter(value);
    setPage(1);
    setExpandedId(null);
  };
  const updateFrom = (value) => {
    setFromDate(value);
    setPage(1);
    setExpandedId(null);
  };
  const updateTo = (value) => {
    setToDate(value);
    setPage(1);
    setExpandedId(null);
  };
  const clearFilters = () => {
    setActorFilter('all');
    setActionFilter('all');
    setFromDate('');
    setToDate('');
    setPage(1);
    setExpandedId(null);
  };

  const handleExport = () => {
    if (logs.length === 0) {
      toast.error('There are no audit entries to export.');
      return;
    }
    try {
      const csv = buildCsv(logs);
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `ehub-audit-log-${stamp}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Audit log exported.');
    } catch (err) {
      console.error('Audit log export failed:', err);
      toast.error('Could not export the audit log.');
    }
  };

  const hasFilters =
    actorFilter !== 'all' || actionFilter !== 'all' || Boolean(fromDate) || Boolean(toDate);

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-konami-text flex items-center gap-2">
            <ScrollText size={18} style={{ color: '#003BFF' }} />
            Audit Log
          </h2>
          <p className="text-sm text-konami-text-muted mt-1">
            Every privileged action taken by marketplace admins and the super admin, newest first.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-konami-mid-gray text-konami-text-dim hover:text-konami-text transition-colors disabled:opacity-60"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={loading || logs.length === 0}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-bold uppercase tracking-wide rounded-lg text-white transition-colors disabled:opacity-60"
            style={{ background: '#003BFF' }}
          >
            <Download size={14} />
            Export CSV
          </button>
        </div>
      </div>

      <div className="bg-white border border-konami-mid-gray rounded-xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-konami-text-muted mb-1">
              Actor
            </span>
            <select
              value={actorFilter}
              onChange={(event) => updateActor(event.target.value)}
              className="input-field !py-2.5 !text-sm"
            >
              <option value="all">All actors</option>
              {actorOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                  {option.role ? ` (${option.role})` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-konami-text-muted mb-1">
              Action
            </span>
            <select
              value={actionFilter}
              onChange={(event) => updateAction(event.target.value)}
              className="input-field !py-2.5 !text-sm"
            >
              <option value="all">All actions</option>
              {actionOptions.map((action) => (
                <option key={action} value={action}>
                  {actionLabel(action)}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-konami-text-muted mb-1">
              From
            </span>
            <input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(event) => updateFrom(event.target.value)}
              className="input-field !py-2.5 !text-sm"
            />
          </label>

          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-konami-text-muted mb-1">
              To
            </span>
            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(event) => updateTo(event.target.value)}
              className="input-field !py-2.5 !text-sm"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
          <p className="text-xs text-konami-text-muted">
            {filteredLogs.length === 1
              ? '1 entry'
              : `${filteredLogs.length} entries`}
            {hasFilters ? ' match your filters' : ' recorded'}
            {logs.length >= MAX_LOGS ? ` (showing the latest ${MAX_LOGS})` : ''}.
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-semibold"
              style={{ color: '#003BFF' }}
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div
          className="rounded-lg px-4 py-3 text-sm"
          style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
        >
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-konami-mid-gray rounded-xl p-8 flex items-center justify-center gap-2 text-sm text-konami-text-muted">
          <Loader2 size={16} className="animate-spin" />
          Loading audit entries…
        </div>
      ) : pageRows.length === 0 ? (
        <div className="bg-white border border-konami-mid-gray rounded-xl p-10 text-center">
          <span
            className="inline-flex items-center justify-center rounded-full mb-3"
            style={{ width: 52, height: 52, background: '#EFF6FF', color: '#003BFF' }}
          >
            <ScrollText size={26} />
          </span>
          <p className="font-heading text-base font-bold text-konami-text mb-1">
            {logs.length === 0 ? 'No audit activity yet.' : 'No entries match your filters.'}
          </p>
          <p className="text-sm text-konami-text-muted">
            {logs.length === 0
              ? 'Actions taken from the Marketplace Control Centre will appear here.'
              : 'Try widening the date range or clearing the actor and action filters.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-konami-mid-gray rounded-xl overflow-hidden">
          <div className="hidden md:grid grid-cols-[170px_1.2fr_1fr_1.6fr_24px] gap-3 px-4 py-2.5 bg-konami-light-gray border-b border-konami-mid-gray text-[10px] font-bold uppercase tracking-wider text-konami-text-muted">
            <span>Timestamp</span>
            <span>Actor</span>
            <span>Action</span>
            <span>Target</span>
            <span />
          </div>

          <div className="divide-y divide-konami-mid-gray">
            {pageRows.map((log) => {
              const expanded = expandedId === log.id;
              const metadataEntries = Object.entries(log.metadata || {});
              return (
                <div key={log.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : log.id)}
                    className="w-full text-left px-4 py-3 grid grid-cols-1 md:grid-cols-[170px_1.2fr_1fr_1.6fr_24px] gap-x-3 gap-y-2 items-center hover:bg-konami-light-gray transition-colors"
                    aria-expanded={expanded}
                  >
                    <span className="text-xs text-konami-text-muted md:text-konami-text">
                      {formatTimestamp(log.timestamp)}
                    </span>

                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-konami-text truncate">
                        {log.actorEmail || log.actorUid || 'Unknown actor'}
                      </span>
                      <span className="block text-[11px] text-konami-text-muted capitalize">
                        {log.actorRole === 'superAdmin'
                          ? 'Super admin'
                          : log.actorRole === 'marketplaceAdmin'
                            ? 'Marketplace admin'
                            : log.actorRole || 'Unknown role'}
                      </span>
                    </span>

                    <span>
                      <span
                        className="inline-flex items-center px-2 py-1 rounded-md text-[11px] font-bold"
                        style={badgeStyle(log.action)}
                      >
                        {actionLabel(log.action)}
                      </span>
                    </span>

                    <span className="text-sm text-konami-text min-w-0 truncate">
                      {log.targetDescription || log.targetId || '—'}
                    </span>

                    <span className="hidden md:flex justify-end text-konami-text-muted">
                      {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {expanded && (
                    <div className="px-4 pb-4 pt-1 bg-konami-light-gray/60">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-konami-text-muted">
                            Target type
                          </p>
                          <p className="text-sm text-konami-text">{log.targetType || '—'}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-konami-text-muted">
                            Target ID
                          </p>
                          <p className="text-sm text-konami-text break-all">{log.targetId || '—'}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-konami-text-muted">
                            IP address
                          </p>
                          <p className="text-sm text-konami-text break-all">{log.ip || 'unknown'}</p>
                        </div>
                      </div>

                      <p className="text-[10px] font-bold uppercase tracking-wider text-konami-text-muted mb-1.5">
                        Metadata
                      </p>
                      {metadataEntries.length === 0 ? (
                        <p className="text-sm text-konami-text-muted">No extra details recorded.</p>
                      ) : (
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                          {metadataEntries.map(([key, value]) => (
                            <div key={key} className="flex gap-2 text-sm">
                              <dt className="text-konami-text-muted shrink-0">{key}:</dt>
                              <dd className="text-konami-text break-all">{formatMetaValue(value)}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!loading && filteredLogs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-konami-text-muted">
            Page {safePage} of {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={safePage <= 1}
              className="px-3 py-2 text-xs font-semibold rounded-lg border border-konami-mid-gray text-konami-text hover:bg-konami-light-gray transition-colors disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={safePage >= totalPages}
              className="px-3 py-2 text-xs font-semibold rounded-lg border border-konami-mid-gray text-konami-text hover:bg-konami-light-gray transition-colors disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
