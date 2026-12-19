import { useEffect, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import {
  formatElapsedSince,
  formatRemainingTime,
  handoverProgressOf,
} from '../../../utils/handover';

/**
 * Shared 5-stage handover progress bar used on Orders and Sold Accounts cards
 * in both admin dashboards and in order detail views.
 *
 * Shows every handover stage with its completion time, the time since payment,
 * highlights orange after 1 hour without "Seller Shared Login", turns red after
 * 5 hours, and shows the remaining buyer checking window once Handover Done is
 * reached. Data comes from the shared backend handoverProgress payload, with a
 * live local recompute so colours tick over without waiting for a refetch.
 */

const PALETTES = {
  dark: {
    surface: 'rgba(255,255,255,0.04)',
    border: 'rgba(255,255,255,0.1)',
    text: '#FFFFFF',
    subText: 'rgba(255,255,255,0.82)',
    muted: 'rgba(255,255,255,0.5)',
    track: 'rgba(255,255,255,0.14)',
    blue: '#4D82FF',
    blueSoft: 'rgba(0,59,255,0.16)',
    blueBorder: 'rgba(0,59,255,0.36)',
    orange: '#FB923C',
    orangeBg: 'rgba(249,115,22,0.14)',
    orangeBorder: 'rgba(249,115,22,0.34)',
    red: '#F87171',
    redBg: 'rgba(220,38,38,0.16)',
    redBorder: 'rgba(248,113,113,0.36)',
    neutralBg: 'rgba(255,255,255,0.06)',
    neutralBorder: 'rgba(255,255,255,0.12)',
  },
  light: {
    surface: '#F9FAFB',
    border: '#E5E7EB',
    text: '#111827',
    subText: '#374151',
    muted: '#6B7280',
    track: '#E5E7EB',
    blue: '#003BFF',
    blueSoft: '#EFF4FF',
    blueBorder: '#D6E2FF',
    orange: '#C2410C',
    orangeBg: '#FFF7ED',
    orangeBorder: '#FED7AA',
    red: '#B91C1C',
    redBg: '#FEF2F2',
    redBorder: '#FECACA',
    neutralBg: '#FFFFFF',
    neutralBorder: '#E5E7EB',
  },
};

const STAGE_TIME_FORMAT = new Intl.DateTimeFormat('en-KE', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatStageStamp(ms) {
  if (ms == null) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return STAGE_TIME_FORMAT.format(date);
}

export default function HandoverProgressBar({ order, now, theme = 'light', className = '' }) {
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    if (Number.isFinite(now)) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [now]);

  const progress = handoverProgressOf(order, Number.isFinite(now) ? now : clock);
  const hasActivity = Boolean(progress.stage) || progress.stages.some((stage) => stage.reached);
  if (!hasActivity) return null;

  const c = PALETTES[theme] || PALETTES.light;
  const { urgency } = progress;
  const urgentColor = urgency === 'red' ? c.red : urgency === 'orange' ? c.orange : c.blue;
  const reachedCount = progress.stages.filter((stage) => stage.reached).length;

  const pillStyle =
    urgency === 'red'
      ? { background: c.redBg, border: `1px solid ${c.redBorder}`, color: c.red }
      : urgency === 'orange'
        ? { background: c.orangeBg, border: `1px solid ${c.orangeBorder}`, color: c.orange }
        : { background: c.neutralBg, border: `1px solid ${c.neutralBorder}`, color: c.subText };

  const windowMinutesLeft = Math.ceil((progress.verificationRemainingMs || 0) / 60000);
  const windowEndingSoon = progress.verificationStatus === 'active' && windowMinutesLeft <= 5;

  return (
    <div
      className={`min-w-0 ${className}`}
      style={{ background: c.surface, border: `1px solid ${c.border}`, borderRadius: 12, padding: 12 }}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <p
            className="text-[10px] font-bold uppercase tracking-[0.12em]"
            style={{ color: c.muted }}
          >
            Handover progress
          </p>
          <p className="text-[11px] font-semibold mt-0.5" style={{ color: c.text }}>
            {reachedCount} of {progress.stages.length} stages completed
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
          style={pillStyle}
        >
          <Clock size={12} />
          {progress.elapsedMs != null
            ? `Since payment: ${formatElapsedSince(progress.elapsedMs)}`
            : 'Payment time not recorded'}
        </span>
      </div>

      <div
        className="mt-3 grid grid-cols-5 gap-1"
        role="list"
        aria-label="Handover stages"
      >
        {progress.stages.map((stage) => {
          const waitingOnLogin =
            stage.stage === 'seller_shared_login' && !stage.reached && urgency !== 'none';
          const segmentColor = stage.reached ? c.blue : waitingOnLogin ? urgentColor : c.track;
          const labelColor = stage.reached
            ? c.text
            : waitingOnLogin
              ? urgentColor
              : c.muted;
          const timeLabel = stage.reached
            ? formatStageStamp(stage.atMs)
            : waitingOnLogin
              ? 'Waiting'
              : 'Not yet';
          return (
            <div key={stage.stage} className="min-w-0 text-center" role="listitem">
              <div
                className="w-full rounded-full"
                style={{ height: 6, minWidth: 0, background: segmentColor }}
              />
              <p
                className="mt-1.5 text-[9px] sm:text-[10px] font-bold leading-tight break-words"
                style={{ color: labelColor }}
              >
                {stage.label}
              </p>
              {stage.optional && (
                <p
                  className="text-[8px] font-semibold uppercase tracking-wide"
                  style={{ color: c.muted }}
                >
                  Optional
                </p>
              )}
              <p
                className="mt-0.5 text-[9px] sm:text-[10px] font-semibold leading-tight break-words font-mono"
                style={{ color: stage.reached ? c.subText : waitingOnLogin ? urgentColor : c.muted }}
                title={
                  stage.reached
                    ? `${stage.label}: ${formatStageStamp(stage.atMs)}`
                    : `${stage.label}: ${timeLabel}`
                }
              >
                {timeLabel}
              </p>
            </div>
          );
        })}
      </div>

      {urgency === 'orange' && (
        <div
          className="mt-2.5 flex items-start gap-2 rounded-lg px-2.5 py-2 text-[11px] font-bold leading-snug"
          style={{ background: c.orangeBg, border: `1px solid ${c.orangeBorder}`, color: c.orange }}
          role="status"
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span>
            Over 1 hour since payment and the seller has not tapped &quot;I have shared the login
            details&quot;.
          </span>
        </div>
      )}

      {urgency === 'red' && (
        <div
          className="mt-2.5 flex items-start gap-2 rounded-lg px-2.5 py-2 text-[11px] font-bold leading-snug"
          style={{ background: c.redBg, border: `1px solid ${c.redBorder}`, color: c.red }}
          role="status"
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span>
            Over 5 hours since payment and the seller has still not tapped &quot;I have shared the
            login details&quot;. Escalate to the seller now.
          </span>
        </div>
      )}

      {progress.verificationStatus === 'active' && (
        <div
          className="mt-2.5 flex items-start gap-2 rounded-lg px-2.5 py-2 text-[11px] font-bold leading-snug"
          style={
            windowEndingSoon
              ? { background: c.orangeBg, border: `1px solid ${c.orangeBorder}`, color: c.orange }
              : { background: c.blueSoft, border: `1px solid ${c.blueBorder}`, color: c.blue }
          }
        >
          <Clock size={13} className="shrink-0 mt-0.5" />
          <span>
            Buyer checking window open: {formatRemainingTime(progress.verificationRemainingMs)} left
            {progress.verificationDeadlineMs
              ? ` (ends ${formatStageStamp(progress.verificationDeadlineMs)})`
              : ''}
            .
          </span>
        </div>
      )}
    </div>
  );
}
