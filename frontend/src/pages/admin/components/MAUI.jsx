/* eslint-disable react-refresh/only-export-components -- shared design-system module */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';

/**
 * Shared visual primitives for the Marketplace Admin dashboard.
 * Colours mirror the eHub Market design tokens.
 */
export const T = {
  blue: '#003BFF',
  blueHover: '#0030D9',
  navy: '#001450',
  card: '#001E7A',
  border: 'rgba(255,255,255,0.1)',
  borderSoft: 'rgba(255,255,255,0.08)',
  text: '#FFFFFF',
  secondary: 'rgba(255,255,255,0.6)',
  muted: 'rgba(255,255,255,0.35)',
  green: '#16a34a',
  orange: '#F97316',
  red: '#dc2626',
  gold: '#CA8A04',
  yellow: '#FFF100',
  whatsapp: '#25D366',
};

const ICONS = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9.5 21v-6h5v6" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  userPlus: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6" />
      <path d="M22 11h-6" />
    </>
  ),
  cart: (
    <>
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="19" cy="20" r="1.5" />
      <path d="M2 3h3l2.4 12.4a2 2 0 0 0 2 1.6h9.2a2 2 0 0 0 2-1.6L22 7H6" />
    </>
  ),
  wallet: (
    <>
      <path d="M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-2" />
      <path d="M22 12h-6a2 2 0 0 0 0 4h6v-4Z" />
    </>
  ),
  package: (
    <>
      <path d="M21 8.5 12 3 3 8.5v7L12 21l9-5.5v-7Z" />
      <path d="m3 8.5 9 5.5 9-5.5" />
      <path d="M12 21v-7" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10.3 21a2 2 0 0 0 3.4 0" />
    </>
  ),
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </>
  ),
  chevronRight: <path d="m9 18 6-6-6-6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  close: (
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  check: <path d="m20 6-11 11-5-5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>
  ),
  currency: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v12" />
      <path d="M15.5 9.5a3.5 3.5 0 0 0-3.5-2 3 3 0 0 0 0 6 3 3 0 0 1 0 6 3.5 3.5 0 0 1-3.5-2" />
    </>
  ),
  flag: (
    <>
      <path d="M4 22V4" />
      <path d="M4 4h12l-1.5 4L16 12H4" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v5" />
      <path d="M14 11v5" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 4v6h-6" />
      <path d="M3 20v-6h6" />
      <path d="M20 10a8 8 0 0 0-14.6-4.6L3 10" />
      <path d="M4 14a8 8 0 0 0 14.6 4.6L21 14" />
    </>
  ),
  inbox: (
    <>
      <path d="M4 4h16v16H4z" />
      <path d="M4 13h4l2 3h4l2-3h4" />
    </>
  ),
  arrowUp: (
    <>
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </>
  ),
  arrowDown: (
    <>
      <path d="M12 5v14" />
      <path d="m6 13 6 6 6-6" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </>
  ),
  phone: (
    <>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.4 2.1L8.1 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 6v5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9L12 3Z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </>
  ),
  external: (
    <>
      <path d="M14 3h7v7" />
      <path d="M10 14 21 3" />
      <path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
    </>
  ),
  receipt: (
    <>
      <path d="M4 3h16v18l-3-2-3 2-2-2-2 2-3-2-3 2V3Z" />
      <path d="M8 8h8" />
      <path d="M8 12h5" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M4 21h16" />
    </>
  ),
  spinner: <path d="M21 12a9 9 0 1 1-6.2-8.5" />,
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
};

export function Icon({ name, size = 20, className = '', strokeWidth = 2, style }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
    >
      {ICONS[name] || ICONS.info}
    </svg>
  );
}

export function WhatsAppIcon({ size = 18, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.52 3.48A11.88 11.88 0 0 0 12.05 0C5.5 0 .17 5.33.17 11.88c0 2.09.55 4.13 1.6 5.93L0 24l6.34-1.66a11.85 11.85 0 0 0 5.7 1.45h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.15-3.41-8.43ZM12.05 21.78h-.01a9.86 9.86 0 0 1-5.02-1.37l-.36-.21-3.76.99 1-3.67-.24-.38a9.84 9.84 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.9-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.9 6.99c0 5.45-4.44 9.89-9.89 9.89Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.06 2.88 1.21 3.08c.15.2 2.09 3.19 5.07 4.47.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35Z" />
    </svg>
  );
}

export function Skeleton({ className = '', style }) {
  return <div className={`ma-skeleton rounded-lg ${className}`} style={style} aria-hidden="true" />;
}

export function ErrorState({ message = 'Something went wrong.', onRetry }) {
  return (
    <div
      className="rounded-xl p-6 text-center ma-fade"
      style={{ background: 'rgba(220,38,38,0.10)', border: '1px solid rgba(220,38,38,0.35)' }}
    >
      <div
        className="w-10 h-10 rounded-full mx-auto mb-3 flex items-center justify-center"
        style={{ background: 'rgba(220,38,38,0.18)', color: '#FCA5A5' }}
      >
        <Icon name="alert" size={20} />
      </div>
      <p className="font-semibold text-white">Could not load this section</p>
      <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.55)' }}>{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors"
          style={{ background: T.blue }}
        >
          <Icon name="refresh" size={16} />
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, description, actionLabel, onAction }) {
  return (
    <div className="rounded-xl px-6 py-12 text-center ma-fade" style={{ background: T.card, border: `1px solid ${T.borderSoft}` }}>
      <div
        className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center"
        style={{ background: 'rgba(0,59,255,0.15)', color: '#7FA3FF' }}
      >
        <Icon name={icon} size={26} />
      </div>
      <h3 className="font-semibold text-white">{title}</h3>
      {description && (
        <p className="text-sm mt-1 max-w-sm mx-auto" style={{ color: 'rgba(255,255,255,0.45)' }}>
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white"
          style={{ background: T.blue }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, maxWidth = 'md:max-w-2xl' }) {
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
      className="fixed inset-0 z-[70] flex items-end md:items-center md:justify-center md:p-4"
      style={{ background: 'rgba(0,6,26,0.75)', backdropFilter: 'blur(3px)' }}
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        className={`w-full ${maxWidth} flex flex-col ma-sheet rounded-t-2xl md:rounded-2xl`}
        style={{
          background: T.card,
          border: `1px solid ${T.border}`,
          maxHeight: '92vh',
        }}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div
          className="flex items-start justify-between gap-4 px-4 md:px-6 py-4 shrink-0"
          style={{ borderBottom: `1px solid ${T.border}` }}
        >
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white truncate">{title}</h2>
            {subtitle && <p className="text-xs mt-0.5 truncate" style={{ color: T.secondary }}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg transition-colors shrink-0"
            style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.65)' }}
            aria-label="Close"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="ma-scroll overflow-y-auto px-4 md:px-6 py-4 md:py-5 flex-1">{children}</div>

        {footer && (
          <div className="px-4 md:px-6 py-4 shrink-0" style={{ borderTop: `1px solid ${T.border}` }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

async function writeClipboard(text) {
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

export function CopyButton({ value, label = 'Copy', iconOnly = false, className = '' }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const handleCopy = async (event) => {
    event.stopPropagation();
    if (!value) {
      toast.error('Nothing to copy');
      return;
    }
    const ok = await writeClipboard(String(value));
    if (ok) {
      setCopied(true);
      toast.success('Copied');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } else {
      toast.error('Could not copy');
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors ${className}`}
      style={{
        background: 'rgba(0,59,255,0.16)',
        color: copied ? '#86EFAC' : '#8FB0FF',
        border: '1px solid rgba(0,59,255,0.32)',
        padding: iconOnly ? '8px' : '7px 10px',
        fontSize: 12,
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} size={14} />
      {!iconOnly && <span>{copied ? 'Copied' : label}</span>}
    </button>
  );
}

export function normalizePhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  else if (digits.length === 9) digits = `254${digits}`;
  return digits;
}

export function WhatsAppButton({ phone, message, label = 'Chat on WhatsApp', className = '' }) {
  const number = normalizePhone(phone);
  const href = number ? `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}` : null;

  const base = `w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold transition-opacity ${className}`;
  const style = {
    background: number ? T.whatsapp : 'rgba(37,211,102,0.25)',
    color: '#FFFFFF',
    opacity: number ? 1 : 0.55,
  };

  if (!href) {
    return (
      <button type="button" className={base} style={style} onClick={() => toast.error('No phone number on file')} disabled>
        <WhatsAppIcon size={17} />
        {label}
      </button>
    );
  }

  return (
    <a href={href} target="_blank" rel="noreferrer" className={base} style={style} onClick={(event) => event.stopPropagation()}>
      <WhatsAppIcon size={17} />
      {label}
    </a>
  );
}

const STATUS_META = {
  pending_payment: { label: 'Pending Payment', color: '#FACC15', bg: 'rgba(250,204,21,0.12)', border: 'rgba(250,204,21,0.32)' },
  awaiting_seller_delivery: { label: 'Awaiting Login Share', color: '#60A5FA', bg: 'rgba(96,165,250,0.13)', border: 'rgba(96,165,250,0.32)' },
  credentials_submitted: { label: 'Login Shared', color: '#C4B5FD', bg: 'rgba(167,139,250,0.14)', border: 'rgba(167,139,250,0.32)' },
  disputed: { label: 'Disputed', color: '#FB923C', bg: 'rgba(249,115,22,0.14)', border: 'rgba(249,115,22,0.34)' },
  completed: { label: 'Completed', color: '#4ADE80', bg: 'rgba(22,163,74,0.15)', border: 'rgba(22,163,74,0.34)' },
  payment_failed: { label: 'Payment Failed', color: '#F87171', bg: 'rgba(220,38,38,0.14)', border: 'rgba(220,38,38,0.34)' },
  expired: { label: 'Expired', color: '#F87171', bg: 'rgba(220,38,38,0.14)', border: 'rgba(220,38,38,0.34)' },
  refunded: { label: 'Refunded', color: 'rgba(255,255,255,0.65)', bg: 'rgba(255,255,255,0.07)', border: 'rgba(255,255,255,0.16)' },
  cancelled: { label: 'Cancelled', color: 'rgba(255,255,255,0.65)', bg: 'rgba(255,255,255,0.07)', border: 'rgba(255,255,255,0.16)' },
  pending: { label: 'Pending', color: '#FACC15', bg: 'rgba(250,204,21,0.12)', border: 'rgba(250,204,21,0.32)' },
  approved: { label: 'Approved', color: '#4ADE80', bg: 'rgba(22,163,74,0.15)', border: 'rgba(22,163,74,0.34)' },
  suspended: { label: 'Suspended', color: '#F87171', bg: 'rgba(220,38,38,0.14)', border: 'rgba(220,38,38,0.34)' },
  active: { label: 'Active', color: '#4ADE80', bg: 'rgba(22,163,74,0.15)', border: 'rgba(22,163,74,0.34)' },
  sold: { label: 'Sold', color: '#60A5FA', bg: 'rgba(96,165,250,0.13)', border: 'rgba(96,165,250,0.32)' },
  flagged: { label: 'Flagged', color: '#FB923C', bg: 'rgba(249,115,22,0.14)', border: 'rgba(249,115,22,0.34)' },
  removed: { label: 'Removed', color: '#F87171', bg: 'rgba(220,38,38,0.14)', border: 'rgba(220,38,38,0.34)' },
  paid: { label: 'Paid', color: '#4ADE80', bg: 'rgba(22,163,74,0.15)', border: 'rgba(22,163,74,0.34)' },
};

export function StatusBadge({ status, label, className = '' }) {
  const meta = STATUS_META[status] || {
    label: status ? String(status).replace(/_/g, ' ') : 'Unknown',
    color: 'rgba(255,255,255,0.65)',
    bg: 'rgba(255,255,255,0.07)',
    border: 'rgba(255,255,255,0.16)',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${className}`}
      style={{ color: meta.color, background: meta.bg, border: `1px solid ${meta.border}` }}
    >
      {label || meta.label}
    </span>
  );
}

const TIER_META = {
  standard: { color: 'rgba(255,255,255,0.65)', bg: 'rgba(255,255,255,0.08)', border: 'rgba(255,255,255,0.16)' },
  silver: { color: '#E5E7EB', bg: 'rgba(229,231,235,0.12)', border: 'rgba(229,231,235,0.26)' },
  gold: { color: '#FACC15', bg: 'rgba(202,138,4,0.16)', border: 'rgba(202,138,4,0.36)' },
  platinum: { color: '#C4B5FD', bg: 'rgba(167,139,250,0.14)', border: 'rgba(167,139,250,0.32)' },
  diamond: { color: '#67E8F9', bg: 'rgba(34,211,238,0.12)', border: 'rgba(34,211,238,0.3)' },
  bronze: { color: '#D6A06A', bg: 'rgba(205,127,50,0.14)', border: 'rgba(205,127,50,0.34)' },
  legendary: { color: '#C4B5FD', bg: 'rgba(155,89,182,0.16)', border: 'rgba(155,89,182,0.36)' },
  epic: { color: '#F0ABFC', bg: 'rgba(217,70,239,0.13)', border: 'rgba(217,70,239,0.32)' },
  'new seller': { color: 'rgba(255,255,255,0.65)', bg: 'rgba(255,255,255,0.08)', border: 'rgba(255,255,255,0.16)' },
  rising: { color: '#8FB0FF', bg: 'rgba(0,59,255,0.16)', border: 'rgba(0,59,255,0.36)' },
  trusted: { color: '#FB923C', bg: 'rgba(249,115,22,0.14)', border: 'rgba(249,115,22,0.34)' },
  elite: { color: '#C4B5FD', bg: 'rgba(124,58,237,0.16)', border: 'rgba(124,58,237,0.36)' },
  'top seller': { color: '#FACC15', bg: 'rgba(202,138,4,0.16)', border: 'rgba(202,138,4,0.36)' },
};

export function TierBadge({ tier = 'standard' }) {
  const key = String(tier || 'standard').toLowerCase();
  const meta = TIER_META[key] || TIER_META.standard;
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
      style={{ color: meta.color, background: meta.bg, border: `1px solid ${meta.border}` }}
    >
      {key}
    </span>
  );
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-KE', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function timeAgo(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Date.now() - date.getTime();
  if (diff < 0) return 'Just now';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(value);
}

export function elapsedLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Math.max(0, Date.now() - date.getTime());
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
