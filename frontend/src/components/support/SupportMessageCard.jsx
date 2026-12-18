import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, MessageCircle } from 'lucide-react';

const C = {
  blue: '#003BFF',
  blueSoft: '#EFF4FF',
  blueBorder: '#C7D7FF',
  yellow: '#FFF100',
  yellowSoft: '#FFFBE6',
  yellowBorder: '#F5E600',
  text: '#111827',
  textMuted: '#6B7280',
  border: '#E5E7EB',
  surface: '#F9FAFB',
};

function formatSupportMessageTime(value) {
  if (!value) return '';
  const date = value.toDate ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function shortSupportOrderId(message) {
  if (!message) return '';
  if (message.orderShortId) return String(message.orderShortId).toUpperCase();
  return String(message.orderId || '').slice(0, 8).toUpperCase();
}

export default function SupportMessageCard({
  message,
  onMarkRead,
  showOrderLink = true,
}) {
  const [marking, setMarking] = useState(false);
  const unread = !message.readAt;
  const fromName = message.fromName || 'eHub Market Support';
  const shortId = shortSupportOrderId(message);
  const when = formatSupportMessageTime(message.createdAt);

  const handleMarkRead = async () => {
    if (!unread || marking || !onMarkRead) return;
    setMarking(true);
    try {
      await onMarkRead(message.id);
    } finally {
      setMarking(false);
    }
  };

  return (
    <article
      className="rounded-2xl p-4 min-w-0"
      style={{
        background: '#FFFFFF',
        border: `1px solid ${unread ? C.blueBorder : C.border}`,
        borderLeft: `4px solid ${unread ? C.blue : C.border}`,
        boxShadow: unread ? '0 8px 24px rgba(0,20,80,0.08)' : 'none',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: C.blueSoft, color: C.blue }}
          >
            <MessageCircle size={17} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-extrabold break-words" style={{ color: C.text }}>
              {fromName}
            </p>
            <p className="text-[11px] mt-0.5" style={{ color: C.textMuted }}>
              {when || 'Just now'}
            </p>
          </div>
        </div>
        <span
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide shrink-0"
          style={
            unread
              ? { background: C.yellow, color: '#111111', border: `1px solid ${C.yellowBorder}` }
              : { background: C.surface, color: C.textMuted, border: `1px solid ${C.border}` }
          }
        >
          {unread ? 'Unread' : 'Read'}
        </span>
      </div>

      {message.orderId && (
        <div className="mt-3">
          {showOrderLink ? (
            <Link
              to={`/orders/${message.orderId}`}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors hover:opacity-90 max-w-full"
              style={{ background: C.blueSoft, color: C.blue, border: `1px solid ${C.blueBorder}` }}
            >
              <ExternalLink size={12} className="shrink-0" />
              <span className="truncate">
                Order #{shortId}{message.orderTitle ? ` - ${message.orderTitle}` : ''}
              </span>
            </Link>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold max-w-full"
              style={{ background: C.blueSoft, color: C.blue, border: `1px solid ${C.blueBorder}` }}
            >
              <span className="truncate">
                Order #{shortId}{message.orderTitle ? ` - ${message.orderTitle}` : ''}
              </span>
            </span>
          )}
        </div>
      )}

      <p
        className="mt-3 text-sm leading-relaxed whitespace-pre-wrap break-words"
        style={{ color: '#374151' }}
      >
        {message.body}
      </p>

      {unread && onMarkRead && (
        <div className="mt-3 pt-3 flex justify-end" style={{ borderTop: `1px solid ${C.border}` }}>
          <button
            type="button"
            onClick={handleMarkRead}
            disabled={marking}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity disabled:opacity-60"
            style={{ background: '#FFFFFF', color: C.blue, border: `1.5px solid ${C.blue}` }}
          >
            <Check size={14} />
            {marking ? 'Marking...' : 'Mark as read'}
          </button>
        </div>
      )}
    </article>
  );
}
