import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronRight, Clock } from 'lucide-react';
import {
  formatElapsedSince,
  formatRemainingTime,
  handoverProgressOf,
} from '../../../utils/handover';

/**
 * "Needs attention" list shown at the top of the Overview tab: orders where the
 * seller tapped "Handover done" and the buyer's 30-minute checking window is
 * still open. Most urgent (least time left) first, shared by both dashboards.
 */

const PALETTES = {
  dark: {
    wrapBg: 'rgba(255,241,0,0.08)',
    wrapBorder: 'rgba(255,241,0,0.32)',
    heading: '#FFF100',
    itemBg: '#001E7A',
    itemBorder: 'rgba(255,255,255,0.1)',
    itemHover: '#002A9E',
    text: '#FFFFFF',
    secondary: 'rgba(255,255,255,0.68)',
    muted: 'rgba(255,255,255,0.45)',
    accent: '#003BFF',
    badgeBg: 'rgba(255,241,0,0.16)',
    badgeText: '#FFF100',
  },
  light: {
    wrapBg: '#FFFBE6',
    wrapBorder: '#F5E600',
    heading: '#111827',
    itemBg: '#FFFFFF',
    itemBorder: '#E5E7EB',
    itemHover: '#F9FAFB',
    text: '#111827',
    secondary: '#4B5563',
    muted: '#6B7280',
    accent: '#003BFF',
    badgeBg: '#FFF100',
    badgeText: '#111827',
  },
};

const DEADLINE_FORMAT = new Intl.DateTimeFormat('en-KE', {
  hour: '2-digit',
  minute: '2-digit',
});

export default function NeedsAttentionList({
  items = [],
  theme = 'light',
  onOpen,
  className = '',
}) {
  const [now, setNow] = useState(() => Date.now());
  const hasItems = Array.isArray(items) && items.length > 0;

  useEffect(() => {
    if (!hasItems) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasItems]);

  if (!hasItems) return null;

  const c = PALETTES[theme] || PALETTES.light;

  return (
    <section
      className={`min-w-0 rounded-2xl p-3 sm:p-4 ${className}`}
      style={{ background: c.wrapBg, border: `1px solid ${c.wrapBorder}` }}
      aria-label="Needs attention"
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="flex items-center justify-center shrink-0 rounded-lg"
            style={{ width: 30, height: 30, background: c.badgeBg, color: c.badgeText }}
          >
            <AlertTriangle size={16} />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold" style={{ color: c.heading }}>
              Needs attention
            </h3>
            <p className="text-[11px] mt-0.5" style={{ color: c.secondary }}>
              Handover done and the buyer&apos;s checking window is still open.
            </p>
          </div>
        </div>
        <span
          className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold shrink-0"
          style={{ background: c.badgeBg, color: c.badgeText }}
        >
          {items.length} open
        </span>
      </div>

      <div className="mt-3 space-y-2">
        {items.map((item) => {
          const progress = handoverProgressOf(item, now);
          const remainingMs = progress.verificationRemainingMs || 0;
          const closed = progress.verificationStatus !== 'active';
          const shortId = item.shortId || String(item.id || '').slice(0, 8).toUpperCase();
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpen?.(item)}
              className="w-full text-left rounded-xl px-3 py-2.5 transition-colors min-w-0"
              style={{ background: c.itemBg, border: `1px solid ${c.itemBorder}`, color: c.text }}
              onMouseEnter={(event) => {
                event.currentTarget.style.background = c.itemHover;
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.background = c.itemBg;
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold break-words">
                    {item.listingTitle || 'Sold account'}
                  </p>
                  <p className="text-[11px] mt-0.5 break-words" style={{ color: c.secondary }}>
                    #{shortId}
                    <span style={{ color: c.muted }}> · </span>
                    {item.buyerName || item.buyerUsername || 'Buyer'}
                    <span style={{ color: c.muted }}> · </span>
                    {item.sellerName || item.sellerUsername || 'Seller'}
                  </p>
                </div>
                <ChevronRight size={16} className="shrink-0 mt-0.5" style={{ color: c.muted }} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-[11px] font-bold">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5"
                  style={{ background: c.badgeBg, color: c.badgeText }}
                >
                  <Clock size={12} />
                  {closed
                    ? 'Window closing'
                    : `${formatRemainingTime(remainingMs)} left${
                        progress.verificationDeadlineMs
                          ? ` · ends ${DEADLINE_FORMAT.format(new Date(progress.verificationDeadlineMs))}`
                          : ''
                      }`}
                </span>
                {progress.elapsedMs != null && (
                  <span style={{ color: c.muted }}>
                    Since payment: {formatElapsedSince(progress.elapsedMs)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
