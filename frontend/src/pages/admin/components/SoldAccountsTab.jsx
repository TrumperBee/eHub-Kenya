import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  ImageOff,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import SafeImage from '../../../components/common/SafeImage';
import AdminMessageModal from './AdminMessageModal';
import { formatKES } from '../../../utils/formatters';
import { resolveImageUrl } from '../../../utils/imageUrl';
import { encodeWhatsAppText, normalizeWhatsAppNumber } from '../../../utils/whatsapp';
import { formatMpesaNumber } from '../../../utils/payoutContact';
import {
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  accountLinkTypeLabel,
  disputeReasonLabel,
  stageTimestampMs,
  toMillis,
} from '../../../utils/handover';

/**
 * Sold Accounts tab shared by the Super Admin Command Center and the
 * Marketplace Admin Control Centre. Both dashboards pass in their own service
 * wrappers, and those wrappers call the same backend getSoldAccounts()/
 * getOrderById()/sendBuyerMessageFromAdmin() functions - so the data, status
 * chips, filters and counts are identical everywhere.
 *
 * Styling intentionally uses the eHub Kenya site palette (white, #003BFF,
 * #FFF100) on both dashboards. Mobile-first, wraps everything, never scrolls
 * horizontally.
 */

const C = {
  blue: '#003BFF',
  blueHover: '#0030D9',
  blueSoft: '#EFF4FF',
  blueBorder: '#D6E2FF',
  yellow: '#FFF100',
  yellowSoft: '#FFFBE6',
  yellowBorder: '#F5E600',
  text: '#111827',
  textMuted: '#6B7280',
  textDim: '#9CA3AF',
  border: '#E5E7EB',
  surface: '#F9FAFB',
  orange: '#C2410C',
  orangeBg: '#FFF7ED',
  orangeBorder: '#FED7AA',
  red: '#B91C1C',
  redBg: '#FEF2F2',
  redBorder: '#FECACA',
  green: '#15803D',
  greenBg: '#F0FDF4',
  greenBorder: '#BBF7D0',
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'waiting_delivery', label: 'Awaiting login share' },
  { id: 'verifying', label: 'Checking account' },
  { id: 'completed', label: 'Completed' },
  { id: 'disputed', label: 'Disputed' },
];

const EMPTY_COUNTS = {
  all: 0,
  waiting_delivery: 0,
  verifying: 0,
  completed: 0,
  disputed: 0,
};

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function formatDateTime(value) {
  const ms = toMillis(value);
  if (ms == null) return '-';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function paidMsOf(account) {
  const value = account?.paidAt || account?.createdAt || account?.soldAt;
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function formatElapsed(ms) {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60000);
  if (totalMinutes < 1) return 'just now';
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days}d ${remHours}h` : `${days}d`;
}

/**
 * Live wait state from the payment timestamp. Over 5 hours without
 * credentials turns orange, over 24 hours turns red; once credentials are in
 * the warning is cleared immediately.
 */
function waitStateOf(account, now) {
  const paidMs = paidMsOf(account);
  if (!paidMs) return { elapsed: '', warning: '' };
  const elapsedMs = Math.max(0, now - paidMs);
  const waiting =
    account.stage === 'waiting_delivery' &&
    account.waitingForCredentials !== false &&
    !account.credentialsSubmitted;
  let warning = '';
  if (waiting) {
    if (elapsedMs > TWENTY_FOUR_HOURS_MS) warning = 'red';
    else if (elapsedMs > FIVE_HOURS_MS) warning = 'orange';
  }
  return { elapsed: formatElapsed(elapsedMs), warning };
}

function shortOrderIdOf(value) {
  return String(value || '').slice(0, 8).toUpperCase();
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function WhatsAppGlyph({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
      <path d="M20.52 3.48A11.88 11.88 0 0 0 12.05 0C5.5 0 .17 5.33.17 11.88c0 2.09.55 4.13 1.6 5.93L0 24l6.34-1.66a11.85 11.85 0 0 0 5.7 1.45h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.15-3.41-8.43ZM12.05 21.78h-.01a9.86 9.86 0 0 1-5.02-1.37l-.36-.21-3.76.99 1-3.67-.24-.38a9.84 9.84 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.9-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.9 6.99c0 5.45-4.44 9.89-9.89 9.89Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.06 2.88 1.21 3.08c.15.2 2.09 3.19 5.07 4.47.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35Z" />
    </svg>
  );
}

function CopyPhoneButton({ phone }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!phone) return;
    const ok = await copyToClipboard(String(phone));
    if (!ok) {
      toast.error('Could not copy phone number');
      return;
    }
    setCopied(true);
    toast.success('Phone number copied');
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!phone}
      aria-label="Copy phone number"
      title="Copy phone number"
      className="inline-flex items-center justify-center rounded-lg border p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
      style={{ borderColor: C.border, color: copied ? C.green : C.blue, background: '#FFFFFF' }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function PartyBox({ role, name, username, meta, phone }) {
  const displayName = name || username || 'Unknown';
  const handle = username && username !== displayName ? `@${username.replace(/^@/, '')}` : '';
  const phoneDisplay = phone ? formatMpesaNumber(phone) : '';

  return (
    <div
      className="rounded-xl p-3 min-w-0"
      style={{ background: C.surface, border: `1px solid ${C.border}` }}
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.textMuted }}>
        {role}
      </p>
      <div className="mt-1 flex items-center gap-2 min-w-0">
        <span
          className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
          style={{ background: C.blueSoft, color: C.blue }}
        >
          {displayName[0]?.toUpperCase() || role[0]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold truncate" style={{ color: C.text }}>{displayName}</p>
          <p className="text-[11px] truncate" style={{ color: C.textMuted }}>
            {handle || (role === 'Buyer' ? 'Buyer account' : 'Seller account')}
            {meta ? ` - ${meta}` : ''}
          </p>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 min-w-0">
        <span className="font-mono text-xs break-all min-w-0 flex-1" style={{ color: phone ? C.text : C.textDim }}>
          {phoneDisplay || 'No phone on file'}
        </span>
        <CopyPhoneButton phone={phone} />
      </div>
    </div>
  );
}

function StageChip({ label, active, tone = 'blue' }) {
  const activeStyle =
    tone === 'yellow'
      ? { background: C.yellow, color: C.text, borderColor: C.yellow }
      : tone === 'green'
        ? { background: C.green, color: '#FFFFFF', borderColor: C.green }
        : tone === 'red'
          ? { background: '#C8102E', color: '#FFFFFF', borderColor: '#C8102E' }
          : { background: C.blue, color: '#FFFFFF', borderColor: C.blue };

  const inactiveStyle = {
    background: '#FFFFFF',
    color: C.textDim,
    borderColor: C.border,
  };

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold leading-tight"
      style={active ? activeStyle : inactiveStyle}
    >
      {active && <Check size={11} className="shrink-0" />}
      {label}
    </span>
  );
}

function WhatsAppAction({ phone, message, label }) {
  const number = normalizeWhatsAppNumber(phone);
  const baseClass =
    'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold transition-colors text-center min-w-0';

  if (!number) {
    return (
      <button
        type="button"
        disabled
        title="No usable phone number on file"
        className={`${baseClass} cursor-not-allowed`}
        style={{ background: '#F3F4F6', color: C.textDim, border: `1px solid ${C.border}` }}
      >
        <WhatsAppGlyph size={15} />
        {label}
      </button>
    );
  }

  const href = `https://wa.me/${number}?text=${encodeWhatsAppText(message)}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`${baseClass} hover:opacity-90`}
      style={{ background: '#25D366', color: '#FFFFFF' }}
    >
      <WhatsAppGlyph size={15} />
      {label}
    </a>
  );
}

function SoldAccountCard({
  account,
  now,
  onOpenPhoto,
  onMessage,
  onOpenOrder,
}) {
  const wait = waitStateOf(account, now);
  const shortId = account.shortId || shortOrderIdOf(account.orderId);
  const title = account.title || 'Untitled listing';
  const photos = Array.isArray(account.photos) ? account.photos : [];
  const stage = account.stage || 'completed';
  const linkLabel = account.accountLinkTypeLabel || accountLinkTypeLabel(account.accountLinkType);
  const linkedElsewhere = Boolean(account.linkedElsewhere);
  const disputeReason = account.disputeReason
    ? account.disputeReasonLabel || disputeReasonLabel(account.disputeReason)
    : '';
  const disputeEvidence = Array.isArray(account.disputeEvidence) ? account.disputeEvidence : [];
  const disputeReplies = Array.isArray(account.disputeReplies) ? account.disputeReplies : [];

  const chips = [
    { key: 'payment', label: 'Payment confirmed', active: Boolean(account.paymentConfirmed), tone: 'blue' },
    {
      key: 'waiting',
      label: 'Awaiting login share',
      active: stage === 'waiting_delivery',
      tone: 'yellow',
    },
    {
      key: 'submitted',
      label: 'Login shared',
      active: Boolean(account.credentialsSubmitted),
      tone: 'blue',
    },
    { key: 'verifying', label: 'Buyer checking account', active: Boolean(account.buyerVerifying), tone: 'blue' },
    { key: 'completed', label: 'Completed', active: stage === 'completed', tone: 'green' },
    { key: 'disputed', label: 'Disputed', active: stage === 'disputed', tone: 'red' },
  ];

  const buyerLabel = account.buyerName || account.buyerUsername || 'there';
  const sellerLabel = account.sellerName || account.sellerUsername || 'there';
  const buyerWaMessage = `Hi ${buyerLabel}, this is eHub Market support about order #${shortId} for "${title}".`;
  const sellerWaMessage = `Hi ${sellerLabel}, this is eHub Market support about order #${shortId} for "${title}".`;

  const divisionLabel = account.division || account.tier || 'Not specified';
  const levelLabel = account.level || 'Not specified';
  const extraStats = [];
  if (account.platform) extraStats.push(`Platform: ${account.platform}`);
  if (account.goldCoins) extraStats.push(`${Number(account.goldCoins).toLocaleString()} gold coins`);
  if (account.gp) extraStats.push(`${Number(account.gp).toLocaleString()} GP`);
  if (account.featuredPlayersCount) extraStats.push(`${account.featuredPlayersCount} featured players`);

  return (
    <article
      className="rounded-2xl p-4 min-w-0"
      style={{ background: '#FFFFFF', border: `1px solid ${C.border}`, boxShadow: '0 8px 24px rgba(0,20,80,0.06)' }}
    >
      {/* Squad photos: thumbnail gallery, tap to enlarge */}
      {photos.length > 0 ? (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {photos.map((photo, index) => (
            <button
              key={`${photo}-${index}`}
              type="button"
              onClick={() => onOpenPhoto({ photos, index })}
              className="block w-full rounded-xl overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003BFF]"
              aria-label={`Enlarge squad photo ${index + 1} of ${photos.length}`}
              title="Tap to enlarge"
            >
              <SafeImage
                src={photo}
                alt={`${title} squad photo ${index + 1}`}
                wrapperClassName="w-full aspect-square"
                width={320}
              />
            </button>
          ))}
        </div>
      ) : (
        <div
          className="rounded-xl flex items-center justify-center gap-2 py-6 text-xs font-semibold"
          style={{ background: C.surface, border: `1px dashed ${C.border}`, color: C.textMuted }}
        >
          <ImageOff size={15} />
          No squad photos on file
        </div>
      )}

      {/* Title + listing metadata */}
      <div className="mt-3 flex items-start justify-between gap-3">
        <h3 className="text-base sm:text-lg font-extrabold leading-snug break-words min-w-0" style={{ color: C.text }}>
          {title}
        </h3>
        {shortId && (
          <span
            className="shrink-0 rounded-lg px-2 py-1 font-mono text-[10px] font-bold"
            style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textMuted }}
          >
            #{shortId}
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <span
          className="inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-bold"
          style={{ background: C.blueSoft, color: C.blue, border: `1px solid ${C.blueBorder}` }}
        >
          Division: {divisionLabel}
        </span>
        <span
          className="inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-bold"
          style={{ background: C.yellowSoft, color: C.text, border: `1px solid ${C.yellowBorder}` }}
        >
          Level: {levelLabel}
        </span>
        {extraStats.map((stat) => (
          <span
            key={stat}
            className="inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-semibold"
            style={{ background: C.surface, color: C.textMuted, border: `1px solid ${C.border}` }}
          >
            {stat}
          </span>
        ))}
        {linkLabel && (
          <span
            className="inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-bold"
            style={
              linkedElsewhere
                ? { background: C.orangeBg, color: C.orange, border: `1px solid ${C.orangeBorder}` }
                : { background: C.surface, color: C.textMuted, border: `1px solid ${C.border}` }
            }
          >
            Linked: {linkLabel}
            {linkedElsewhere ? (account.unlinkAcknowledged ? ' - unlink promised' : ' - unlink not confirmed') : ''}
          </span>
        )}
      </div>

      <p className="mt-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words" style={{ color: '#374151' }}>
        {account.description || 'No description was provided on the listing.'}
      </p>

      {/* Price paid, platform fee, credentials indicator */}
      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div className="rounded-xl px-3 py-2.5 min-w-0" style={{ background: C.blueSoft, border: `1px solid ${C.blueBorder}` }}>
          <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.blue }}>
            Price paid
          </p>
          <p className="text-base sm:text-lg font-extrabold break-words" style={{ color: C.text }}>
            {formatKES(account.saleAmount || 0)}
          </p>
        </div>
        <div className="rounded-xl px-3 py-2.5 min-w-0" style={{ background: C.yellowSoft, border: `1px solid ${C.yellowBorder}` }}>
          <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
            Platform fee ({account.platformFeePercent ?? 0}%)
          </p>
          <p className="text-base sm:text-lg font-extrabold break-words" style={{ color: C.text }}>
            {formatKES(account.fee || 0)}
          </p>
        </div>
        <div
          className="col-span-2 sm:col-span-1 rounded-xl px-3 py-2.5 min-w-0"
          style={{
            background: account.credentialsSubmitted ? C.greenBg : C.surface,
            border: `1px solid ${account.credentialsSubmitted ? C.greenBorder : C.border}`,
          }}
        >
          <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
            Login shared
          </p>
          <p
            className="text-base sm:text-lg font-extrabold"
            style={{ color: account.credentialsSubmitted ? C.green : C.red }}
          >
            {account.credentialsSubmitted ? 'Yes' : 'No'}
          </p>
        </div>
      </div>

      {/* Status chips */}
      <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Sale status">
        {chips.map((chip) => (
          <StageChip key={chip.key} label={chip.label} active={chip.active} tone={chip.tone} />
        ))}
      </div>

      {/* Time since payment + warning */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {wait.elapsed && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
            style={{ background: C.surface, border: `1px solid ${C.border}`, color: '#374151' }}
          >
            <Clock size={13} />
            {account.paidAt ? 'Since payment' : 'Since sale'}: {wait.elapsed}
          </span>
        )}
        {account.stageLabel && (
          <span className="text-[11px] font-semibold" style={{ color: C.textMuted }}>
            Stage: {account.stageLabel}
          </span>
        )}
      </div>

      {wait.warning && (
        <div
          className="mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-bold leading-relaxed"
          style={
            wait.warning === 'red'
              ? { background: C.redBg, border: `1px solid ${C.redBorder}`, color: C.red }
              : { background: C.orangeBg, border: `1px solid ${C.orangeBorder}`, color: C.orange }
          }
          role="status"
        >
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <span>
            {wait.warning === 'red'
              ? 'Over 24 hours without the login shared. Escalate to the seller now.'
              : 'Over 5 hours without the login shared. Seller reminder needed.'}
          </span>
        </div>
      )}

      {(disputeReason || account.disputeDetails || disputeEvidence.length > 0 || disputeReplies.length > 0) && (
        <div
          className="mt-3 rounded-xl px-3 py-2.5 space-y-2"
          style={{ background: C.redBg, border: `1px solid ${C.redBorder}` }}
        >
          <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.red }}>
            Buyer report
          </p>
          {disputeReason && (
            <p className="text-xs font-bold" style={{ color: C.text }}>{disputeReason}</p>
          )}
          {account.disputeDetails && (
            <p className="text-xs whitespace-pre-wrap break-words" style={{ color: '#4B5563' }}>
              {account.disputeDetails}
            </p>
          )}
          {disputeEvidence.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {disputeEvidence.slice(0, 3).map((url, index) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-16 h-16 rounded-lg overflow-hidden"
                  style={{ border: `1px solid ${C.border}`, background: '#FFFFFF' }}
                  aria-label={`Open buyer evidence screenshot ${index + 1}`}
                >
                  <img src={url} alt={`Buyer evidence ${index + 1}`} loading="lazy" className="w-full h-full object-cover" />
                </a>
              ))}
            </div>
          )}
          {disputeReplies.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
                Seller replies ({disputeReplies.length})
              </p>
              {disputeReplies.map((reply, index) => (
                <div
                  key={reply.id || index}
                  className="rounded-lg px-2.5 py-2"
                  style={{ background: '#FFFFFF', border: `1px solid ${C.border}` }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-bold" style={{ color: C.text }}>{reply.name || 'Seller'}</p>
                    <p className="text-[10px]" style={{ color: C.textMuted }}>{formatDateTime(reply.at)}</p>
                  </div>
                  <p className="text-xs mt-0.5 whitespace-pre-wrap break-words" style={{ color: '#4B5563' }}>
                    {reply.message}
                  </p>
                  {Array.isArray(reply.evidence) && reply.evidence.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {reply.evidence.slice(0, 3).map((url, evidenceIndex) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="block w-14 h-14 rounded-lg overflow-hidden"
                          style={{ border: `1px solid ${C.border}` }}
                          aria-label={`Open seller reply screenshot ${evidenceIndex + 1}`}
                        >
                          <img src={url} alt={`Seller reply screenshot ${evidenceIndex + 1}`} loading="lazy" className="w-full h-full object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Seller + buyer */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <PartyBox
          role="Seller"
          name={account.sellerName}
          username={account.sellerUsername}
          meta={account.sellerTier ? `tier: ${account.sellerTier}` : ''}
          phone={account.sellerPhone}
        />
        <PartyBox
          role="Buyer"
          name={account.buyerName}
          username={account.buyerUsername}
          phone={account.buyerPhone}
        />
      </div>

      {/* Actions */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onMessage(account, 'buyer')}
          disabled={!account.buyerId}
          title={account.buyerId ? 'Message the buyer as eHub Market Support' : 'No buyer account linked to this sale'}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: C.blue }}
          onMouseEnter={(event) => { event.currentTarget.style.background = C.blueHover; }}
          onMouseLeave={(event) => { event.currentTarget.style.background = C.blue; }}
        >
          <MessageCircle size={16} />
          Message buyer
        </button>

        <button
          type="button"
          onClick={() => onMessage(account, 'seller')}
          disabled={!account.sellerId}
          title={account.sellerId ? 'Message the seller as eHub Market Support' : 'No seller account linked to this sale'}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: '#FFFFFF', color: C.blue, border: `1.5px solid ${C.blue}` }}
        >
          <MessageCircle size={16} />
          Message seller
        </button>

        <WhatsAppAction phone={account.buyerPhone} message={buyerWaMessage} label="WhatsApp buyer" />
        <WhatsAppAction
          phone={account.sellerWhatsapp || account.sellerPhone}
          message={sellerWaMessage}
          label="WhatsApp seller"
        />

        <button
          type="button"
          onClick={() => onOpenOrder(account.orderId)}
          disabled={!account.orderId}
          title={account.orderId ? 'Open the full order detail' : 'No linked order for this sale'}
          className="sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ background: '#FFFFFF', color: C.blue, border: `1.5px solid ${C.blue}` }}
        >
          <ExternalLink size={15} />
          Open order
        </button>
      </div>
    </article>
  );
}

function CardSkeleton() {
  return (
    <div className="rounded-2xl p-4 animate-pulse" style={{ background: '#FFFFFF', border: `1px solid ${C.border}` }}>
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="aspect-square rounded-xl" style={{ background: '#E5E7EB' }} />
        ))}
      </div>
      <div className="mt-4 h-5 w-2/3 rounded" style={{ background: '#E5E7EB' }} />
      <div className="mt-2 h-3 w-1/2 rounded" style={{ background: '#F3F4F6' }} />
      <div className="mt-3 h-3 w-full rounded" style={{ background: '#F3F4F6' }} />
      <div className="mt-2 h-3 w-5/6 rounded" style={{ background: '#F3F4F6' }} />
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="h-16 rounded-xl" style={{ background: '#F3F4F6' }} />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="h-10 rounded-xl" style={{ background: '#E5E7EB' }} />
        <div className="h-10 rounded-xl" style={{ background: '#E5E7EB' }} />
      </div>
    </div>
  );
}

function LightModal({ title, subtitle, onClose, children, footer, maxWidth = 'sm:max-w-lg' }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center sm:justify-center sm:p-4"
      style={{ background: 'rgba(0,20,80,0.62)', backdropFilter: 'blur(3px)' }}
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        className={`w-full ${maxWidth} flex flex-col rounded-t-2xl sm:rounded-2xl max-h-[92vh]`}
        style={{ background: '#FFFFFF', border: `1px solid ${C.border}`, boxShadow: '0 24px 70px rgba(0,20,80,0.35)' }}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-4 shrink-0" style={{ borderBottom: `1px solid ${C.border}` }}>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold break-words" style={{ color: C.text }}>{title}</h2>
            {subtitle && <p className="text-xs mt-0.5 break-words" style={{ color: C.textMuted }}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg shrink-0"
            style={{ background: C.surface, color: C.textMuted, border: `1px solid ${C.border}` }}
            aria-label="Close"
          >
            <X size={17} />
          </button>
        </div>
        <div className="overflow-y-auto px-4 sm:px-5 py-4 flex-1 min-w-0">{children}</div>
        {footer && (
          <div className="px-4 sm:px-5 py-4 shrink-0" style={{ borderTop: `1px solid ${C.border}` }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function PhotoLightbox({ photos, index, onIndexChange, onClose }) {
  const current = photos[index] || '';
  const url = resolveImageUrl(current, { width: 1600 });

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,10,40,0.88)' }}
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        className="relative w-full max-w-3xl"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Squad photo"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-bold text-white/80">
            Photo {index + 1} of {photos.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/10 text-white"
            aria-label="Close photo"
          >
            <X size={18} />
          </button>
        </div>
        <div className="rounded-2xl overflow-hidden bg-black flex items-center justify-center">
          {url ? (
            <img src={url} alt={`Squad photo ${index + 1}`} className="max-h-[75vh] w-auto max-w-full object-contain" />
          ) : (
            <div className="py-16 px-6 text-center text-sm text-white/70">Photo unavailable</div>
          )}
        </div>
        {photos.length > 1 && (
          <div className="mt-3 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onIndexChange((index - 1 + photos.length) % photos.length)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white"
            >
              <ChevronLeft size={15} /> Previous
            </button>
            <button
              type="button"
              onClick={() => onIndexChange((index + 1) % photos.length)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white"
            >
              Next <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function TimelineRow({ label, time }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2" style={{ borderBottom: `1px solid ${C.border}` }}>
      <span className="text-xs font-semibold" style={{ color: C.text }}>{label}</span>
      <span className="text-[11px] font-mono text-right shrink-0" style={{ color: time ? C.textMuted : C.textDim }}>
        {time ? formatDateTime(time) : '-'}
      </span>
    </div>
  );
}

function OrderDetailModal({ orderId, account, fetchOrderDetail, onClose }) {
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- order detail fetch
    setLoading(true);
    setError('');
    Promise.resolve(fetchOrderDetail(orderId))
      .then((payload) => {
        if (!active) return;
        const data = payload?.order || payload;
        if (!data || !data.id) throw new Error(payload?.error || 'Order not found.');
        setOrder(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.error || err?.message || 'Could not load the order.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId, fetchOrderDetail, reloadTick]);

  const shortId = order?.shortId || shortOrderIdOf(orderId);
  const credentialsText = order?.credentials?.email
    ? `Email: ${order.credentials.email}\nPassword: ${order.credentials.password || ''}`
    : '';
  const stageMap = order?.handoverStages && typeof order.handoverStages === 'object' ? order.handoverStages : {};
  const orderLinkLabel =
    order?.accountLinkTypeLabel || accountLinkTypeLabel(order?.accountLinkType || order?.listingAccountLinkType);
  const orderEvidence = Array.isArray(order?.disputeEvidence) ? order.disputeEvidence : [];
  const orderReplies = Array.isArray(order?.disputeReplies) ? order.disputeReplies : [];
  const orderDisputeReason = order?.disputeReasonLabel
    || (order?.disputeReason ? disputeReasonLabel(order.disputeReason) : '');

  const handleCopyCredentials = async () => {
    if (!credentialsText) return;
    const ok = await copyToClipboard(credentialsText);
    if (ok) toast.success('Login details copied');
    else toast.error('Could not copy login details');
  };

  return (
    <LightModal
      title={`Order #${shortId}`}
      subtitle={order?.listingTitle || account?.title || 'Sold account order'}
      onClose={onClose}
      maxWidth="sm:max-w-xl"
    >
      {loading ? (
        <div className="py-10 flex flex-col items-center gap-2" style={{ color: C.textMuted }}>
          <Loader2 size={22} className="animate-spin" style={{ color: C.blue }} />
          <p className="text-xs font-semibold">Loading order...</p>
        </div>
      ) : error ? (
        <div className="rounded-xl px-4 py-4 text-center" style={{ background: C.redBg, border: `1px solid ${C.redBorder}` }}>
          <p className="text-sm font-bold" style={{ color: C.red }}>{error}</p>
          <button
            type="button"
            onClick={() => setReloadTick((tick) => tick + 1)}
            className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white"
            style={{ background: C.blue }}
          >
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      ) : order ? (
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold"
              style={
                order.status === 'disputed'
                  ? { background: '#C8102E', color: '#FFFFFF' }
                  : order.status === 'completed'
                    ? { background: C.greenBg, color: C.green, border: `1px solid ${C.greenBorder}` }
                    : { background: C.blueSoft, color: C.blue, border: `1px solid ${C.blueBorder}` }
              }
            >
              {order.statusLabel || order.status || 'Order'}
            </span>
            <span className="text-[11px] font-semibold" style={{ color: C.textMuted }}>
              Order ID: <span className="font-mono">{shortId}</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="rounded-xl px-3 py-2.5" style={{ background: C.blueSoft, border: `1px solid ${C.blueBorder}` }}>
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.blue }}>Buyer paid</p>
              <p className="text-base font-extrabold" style={{ color: C.text }}>{formatKES(Number(order.amount) || 0)}</p>
            </div>
            <div className="rounded-xl px-3 py-2.5" style={{ background: C.yellowSoft, border: `1px solid ${C.yellowBorder}` }}>
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
                Platform fee ({order.platformFeePercent ?? 0}%)
              </p>
              <p className="text-base font-extrabold" style={{ color: C.text }}>
                {formatKES(Number(order.platformFee ?? order.fee ?? 0))}
              </p>
            </div>
            <div className="rounded-xl px-3 py-2.5" style={{ background: C.surface, border: `1px solid ${C.border}` }}>
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>Seller receives</p>
              <p className="text-base font-extrabold" style={{ color: C.green }}>
                {formatKES(Number(order.sellerAmount ?? order.payoutAmount ?? 0))}
              </p>
            </div>
          </div>

          {order.listingDescription && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: C.textMuted }}>
                Listing description
              </h3>
              <p className="text-sm leading-relaxed whitespace-pre-wrap break-words" style={{ color: '#374151' }}>
                {order.listingDescription}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <PartyBox
              role="Buyer"
              name={order.buyerName || order.buyerUsername}
              username={order.buyerUsername}
              meta={order.buyerEmail || ''}
              phone={order.buyerPhone}
            />
            <PartyBox
              role="Seller"
              name={order.sellerName || order.sellerUsername}
              username={order.sellerUsername}
              meta={order.sellerEmail || ''}
              phone={order.sellerPhone}
            />
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: C.textMuted }}>
              Timeline
            </h3>
            <div className="rounded-xl px-3" style={{ border: `1px solid ${C.border}` }}>
              <TimelineRow label="Order created" time={order.createdAt} />
              {HANDOVER_STAGES.map((stage) => {
                const entry = stageMap[stage] && typeof stageMap[stage] === 'object' ? stageMap[stage] : {};
                const ms = stageTimestampMs(order, stage);
                const roleLabel = entry.role === 'seller' ? 'Seller' : entry.role === 'buyer' ? 'Buyer' : '';
                const actor = entry.name && roleLabel ? `${entry.name} (${roleLabel})` : entry.name || roleLabel;
                const stageLabel = HANDOVER_STAGE_LABELS[stage] || entry.label || stage;
                return (
                  <TimelineRow
                    key={stage}
                    label={`${stageLabel}${actor ? ` - ${actor}` : ''}${stage === 'buyer_logged_in' || stage === 'buyer_changed_credentials' ? ' (optional)' : ''}`}
                    time={ms}
                  />
                );
              })}
              <TimelineRow label="Completed" time={order.completedAt} />
              {order.disputedAt && <TimelineRow label="Reported a problem" time={order.disputedAt} />}
              {order.resolvedAt && <TimelineRow label="Resolved" time={order.resolvedAt} />}
            </div>
          </div>

          {(order.disputed || order.disputeReason || order.status === 'disputed' || orderEvidence.length > 0 || orderReplies.length > 0) && (
            <div className="rounded-xl px-3 py-3 space-y-2" style={{ background: C.redBg, border: `1px solid ${C.redBorder}` }}>
              <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: C.red }}>Buyer report</h3>
              <p className="text-sm font-semibold break-words" style={{ color: C.text }}>
                {orderDisputeReason || 'No reason recorded.'}
              </p>
              {order.disputeDetails && (
                <p className="text-xs break-words whitespace-pre-wrap" style={{ color: C.textMuted }}>{order.disputeDetails}</p>
              )}
              {order.disputeStatus && (
                <p className="text-[11px] font-semibold" style={{ color: C.textMuted }}>
                  Dispute status: {order.disputeStatus}
                </p>
              )}
              {orderEvidence.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide mb-1" style={{ color: C.textMuted }}>
                    Buyer screenshots ({orderEvidence.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {orderEvidence.map((url, index) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block w-16 h-16 rounded-lg overflow-hidden"
                        style={{ border: `1px solid ${C.border}`, background: '#FFFFFF' }}
                        aria-label={`Open buyer evidence screenshot ${index + 1}`}
                      >
                        <img src={url} alt={`Buyer evidence ${index + 1}`} loading="lazy" className="w-full h-full object-cover" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
              {orderReplies.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
                    Seller replies ({orderReplies.length})
                  </p>
                  {orderReplies.map((reply, index) => (
                    <div
                      key={reply.id || index}
                      className="rounded-lg px-2.5 py-2"
                      style={{ background: '#FFFFFF', border: `1px solid ${C.border}` }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-bold" style={{ color: C.text }}>{reply.name || 'Seller'}</p>
                        <p className="text-[10px]" style={{ color: C.textMuted }}>{formatDateTime(reply.at)}</p>
                      </div>
                      <p className="text-xs mt-0.5 whitespace-pre-wrap break-words" style={{ color: '#4B5563' }}>
                        {reply.message}
                      </p>
                      {Array.isArray(reply.evidence) && reply.evidence.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {reply.evidence.map((url, evidenceIndex) => (
                            <a
                              key={url}
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="block w-14 h-14 rounded-lg overflow-hidden"
                              style={{ border: `1px solid ${C.border}` }}
                              aria-label={`Open seller reply screenshot ${evidenceIndex + 1}`}
                            >
                              <img src={url} alt={`Seller reply screenshot ${evidenceIndex + 1}`} loading="lazy" className="w-full h-full object-cover" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="rounded-xl px-3 py-2" style={{ background: C.surface, border: `1px solid ${C.border}` }}>
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
                Account link
              </p>
              <p className="text-xs font-bold mt-0.5" style={{ color: C.text }}>
                {orderLinkLabel || order?.accountLinkType || 'Not recorded'}
                {order?.linkedElsewhere
                  ? order?.unlinkAcknowledged
                    ? ' - seller promised to unlink before handover'
                    : ' - no unlink promise recorded'
                  : ''}
              </p>
            </div>
            <div className="rounded-xl px-3 py-2" style={{ background: C.surface, border: `1px solid ${C.border}` }}>
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
                Checking window
              </p>
              <p className="text-xs font-bold mt-0.5" style={{ color: C.text }}>
                {order?.verificationDeadline
                  ? `Ends ${formatDateTime(order.verificationDeadline)}`
                  : order?.verificationStartedAt
                    ? `Started ${formatDateTime(order.verificationStartedAt)}`
                    : 'Not started yet'}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: C.textMuted }}>
                Login shared on site
              </h3>
              {credentialsText && (
                <button
                  type="button"
                  onClick={handleCopyCredentials}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold"
                  style={{ borderColor: C.border, color: C.blue, background: '#FFFFFF' }}
                >
                  <Copy size={12} /> Copy login
                </button>
              )}
            </div>
            <div
              className="rounded-xl p-3 font-mono text-xs whitespace-pre-wrap break-all"
              style={{
                background: credentialsText ? '#0B1B4D' : C.surface,
                border: `1px solid ${credentialsText ? '#0B1B4D' : C.border}`,
                color: credentialsText ? '#E5EDFF' : C.textMuted,
                lineHeight: 1.6,
              }}
            >
              {credentialsText || 'No on-site login details. The seller shares the login on WhatsApp.'}
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: C.textMuted }}>
              Shown in order detail only and never included in Sold Accounts cards or lists.
            </p>
          </div>
        </div>
      ) : null}
    </LightModal>
  );
}

export default function SoldAccountsTab({ fetchAccounts, fetchOrderDetail }) {
  const [filter, setFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [lightbox, setLightbox] = useState(null);
  const [composer, setComposer] = useState(null);
  const [orderTarget, setOrderTarget] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- filter/search data fetch
    setLoading(true);
    setError('');
    Promise.resolve(fetchAccounts({ filter, search }))
      .then((payload) => {
        if (!active) return;
        if (!payload || payload.success === false) {
          throw new Error(payload?.error || payload?.message || 'Could not load sold accounts.');
        }
        setData(payload);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.response?.data?.error ||
            err?.response?.data?.message ||
            err?.message ||
            'Could not load sold accounts.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, search, reloadTick, fetchAccounts]);

  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const counts = data?.counts || EMPTY_COUNTS;
  const totalCount = data?.count ?? counts.all ?? accounts.length;
  const allCount = counts.all ?? totalCount;
  const allValue = data?.allTotalValue ?? data?.totalValue ?? 0;
  const shownValue = data?.totalValue ?? 0;

  return (
    <div className="w-full min-w-0 text-[#111827]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold" style={{ color: C.text }}>
            Sold Accounts
          </h2>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: C.textMuted }}>
            {allCount} sold {allCount === 1 ? 'account' : 'accounts'} - {formatKES(allValue)} total
            {data?.platformFeePercent != null ? ` - platform fee ${data.platformFeePercent}%` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReloadTick((tick) => tick + 1)}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-60"
          style={{ background: '#FFFFFF', borderColor: C.border, color: C.text }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Top filters */}
      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Sold account filters">
        {FILTERS.map((item) => {
          const active = filter === item.id;
          const count = counts[item.id] ?? 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(item.id)}
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs sm:text-sm font-bold transition-colors"
              style={
                active
                  ? { background: C.blue, color: '#FFFFFF', borderColor: C.blue }
                  : { background: '#FFFFFF', color: '#374151', borderColor: C.border }
              }
            >
              {item.label}
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold"
                style={
                  active
                    ? { background: 'rgba(255,255,255,0.22)', color: '#FFFFFF' }
                    : { background: '#F3F4F6', color: C.textMuted }
                }
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search */}
      <div className="mt-3 relative">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: C.textMuted }}
        />
        <input
          type="search"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="Search listing title, buyer username or seller username"
          aria-label="Search sold accounts"
          className="w-full rounded-xl border bg-white py-2.5 pl-9 pr-3 text-sm outline-none"
          style={{ borderColor: C.border, color: C.text }}
          onFocus={(event) => { event.currentTarget.style.borderColor = C.blue; }}
          onBlur={(event) => { event.currentTarget.style.borderColor = C.border; }}
        />
      </div>

      {/* Body */}
      {error ? (
        <div
          className="mt-4 rounded-2xl px-4 py-6 text-center"
          style={{ background: C.redBg, border: `1px solid ${C.redBorder}` }}
        >
          <p className="text-sm font-bold" style={{ color: C.red }}>{error}</p>
          <button
            type="button"
            onClick={() => setReloadTick((tick) => tick + 1)}
            className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
            style={{ background: C.blue }}
          >
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      ) : loading && accounts.length === 0 ? (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, index) => (
            <CardSkeleton key={index} />
          ))}
        </div>
      ) : accounts.length === 0 ? (
        <div
          className="mt-4 rounded-2xl px-5 py-12 text-center"
          style={{ background: '#FFFFFF', border: `1px solid ${C.border}` }}
        >
          <div
            className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
            style={{ background: C.blueSoft, color: C.blue }}
          >
            <Search size={21} />
          </div>
          <h3 className="text-sm font-extrabold" style={{ color: C.text }}>
            {allCount === 0 ? 'No sold accounts yet' : 'No sold accounts match this view'}
          </h3>
          <p className="text-xs mt-1" style={{ color: C.textMuted }}>
            {allCount === 0
              ? 'Paid orders appear here as soon as a buyer completes payment.'
              : 'Try another filter or clear the search.'}
          </p>
          {(filter !== 'all' || searchInput) && allCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setSearchInput('');
              }}
              className="mt-4 inline-flex items-center rounded-xl px-4 py-2.5 text-xs font-bold text-white"
              style={{ background: C.blue }}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="mt-3 text-[11px] font-semibold" style={{ color: C.textMuted }}>
            Showing {accounts.length} of {allCount} sold {allCount === 1 ? 'account' : 'accounts'} -{' '}
            {formatKES(shownValue)} shown
            {search ? ` for "${search}"` : ''}
          </p>
          <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-4">
            {accounts.map((account) => (
              <SoldAccountCard
                key={`${account.id || account.listingId || account.orderId}-${account.orderId || ''}`}
                account={account}
                now={now}
                onOpenPhoto={setLightbox}
                onMessage={(account, role) => setComposer({ account, role })}
                onOpenOrder={(orderId) => {
                  if (!orderId) return;
                  setOrderTarget({ orderId, account });
                }}
              />
            ))}
          </div>
        </>
      )}

      {lightbox && (
        <PhotoLightbox
          photos={lightbox.photos}
          index={lightbox.index}
          onIndexChange={(index) => setLightbox((current) => (current ? { ...current, index } : current))}
          onClose={() => setLightbox(null)}
        />
      )}

      {composer && (
        <AdminMessageModal
          theme="light"
          parties={[
            {
              role: 'buyer',
              uid: composer.account.buyerId,
              name: composer.account.buyerName || composer.account.buyerUsername,
              username: composer.account.buyerUsername,
            },
            {
              role: 'seller',
              uid: composer.account.sellerId,
              name: composer.account.sellerName || composer.account.sellerUsername,
              username: composer.account.sellerUsername,
            },
          ]}
          initialRole={composer.role}
          orderId={composer.account.orderId}
          orderTitle={composer.account.title || ''}
          onClose={() => setComposer(null)}
        />
      )}

      {orderTarget && (
        <OrderDetailModal
          orderId={orderTarget.orderId}
          account={orderTarget.account}
          fetchOrderDetail={fetchOrderDetail}
          onClose={() => setOrderTarget(null)}
        />
      )}
    </div>
  );
}
