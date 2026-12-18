import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { useSupportMessages } from '../../hooks/useSupportMessages';
import SupportMessageCard from './SupportMessageCard';
import ReplyToSupportButton from './ReplyToSupportButton';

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
  red: '#B91C1C',
  redBg: '#FEF2F2',
  redBorder: '#FECACA',
};

/**
 * "Messages from eHub" section on the order detail page. Shows only messages
 * tied to this order, with unread badge / read state and one WhatsApp reply.
 */
export default function OrderSupportMessages({ orderId, orderShortId = '' }) {
  const { messages, loading, error, unreadCount, markRead, markAllRead, reload } =
    useSupportMessages({ orderId, max: 100 });

  if (!orderId) return null;

  const handleMarkRead = async (messageId) => {
    const ok = await markRead(messageId);
    if (!ok) toast.error('Could not mark the message as read. Try again.');
  };

  const handleMarkAllRead = async () => {
    const ok = await markAllRead();
    if (ok) toast.success('All messages marked as read');
    else toast.error('Could not mark messages as read. Try again.');
  };

  return (
    <section
      className="rounded-2xl overflow-hidden min-w-0"
      style={{ background: '#FFFFFF', border: `1px solid ${C.border}`, boxShadow: '0 4px 18px rgba(0,20,80,0.05)' }}
      aria-label="Messages from eHub"
    >
      <div
        className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
        style={{ background: C.blue, color: '#FFFFFF' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ background: 'rgba(255,255,255,0.16)', color: C.yellow }}
          >
            <Inbox size={16} />
          </span>
          <div className="min-w-0">
            <p className="font-heading text-sm font-extrabold uppercase tracking-wide">
              Messages from eHub
            </p>
            <p className="text-[11px]" style={{ color: 'rgba(255,255,255,0.72)' }}>
              Support messages about this order
            </p>
          </div>
          {unreadCount > 0 && (
            <span
              className="ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0"
              style={{ background: C.yellow, color: '#111111' }}
            >
              {unreadCount} unread
            </span>
          )}
        </div>
        <Link
          to="/inbox"
          className="text-[11px] font-bold uppercase tracking-wide underline underline-offset-2 shrink-0"
          style={{ color: C.yellow }}
        >
          Open Inbox
        </Link>
      </div>

      <div className="p-4 space-y-3 min-w-0">
        {unreadCount > 1 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-2.5 py-1.5"
              style={{ background: C.surface, color: C.text, border: `1px solid ${C.border}` }}
            >
              <Check size={12} />
              Mark all as read
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-6 flex flex-col items-center gap-2" style={{ color: C.textMuted }}>
            <Loader2 size={18} className="animate-spin" style={{ color: C.blue }} />
            <p className="text-xs font-semibold">Loading messages...</p>
          </div>
        ) : error ? (
          <div
            className="rounded-xl px-3 py-3 text-center"
            style={{ background: C.redBg, border: `1px solid ${C.redBorder}` }}
          >
            <p className="text-xs font-bold" style={{ color: C.red }}>{error}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold text-white"
              style={{ background: C.blue }}
            >
              <RefreshCw size={12} /> Try again
            </button>
          </div>
        ) : messages.length === 0 ? (
          <p className="text-xs text-center py-4" style={{ color: C.textMuted }}>
            No messages from eHub support about this order yet.
          </p>
        ) : (
          <div className="space-y-3">
            {messages.map((message) => (
              <SupportMessageCard
                key={message.id}
                message={message}
                onMarkRead={handleMarkRead}
                showOrderLink={false}
              />
            ))}
          </div>
        )}

        <div
          className="pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
          style={{ borderTop: `1px solid ${C.border}` }}
        >
          <p className="text-[11px] leading-relaxed" style={{ color: C.textMuted }}>
            Replies go to eHub Market Support on WhatsApp. Never share passwords in public chat.
          </p>
          <ReplyToSupportButton orderId={orderId} orderShortId={orderShortId} className="shrink-0" />
        </div>
      </div>
    </section>
  );
}
