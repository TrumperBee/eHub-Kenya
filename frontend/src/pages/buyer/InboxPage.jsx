import { useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { useSupportMessages } from '../../hooks/useSupportMessages';
import SupportMessageCard from '../../components/support/SupportMessageCard';
import ReplyToSupportButton from '../../components/support/ReplyToSupportButton';

const C = {
  blue: '#003BFF',
  blueHover: '#0030D9',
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

function InboxSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 3 }).map((_, index) => (
        <div
          key={index}
          className="rounded-2xl p-4 animate-pulse"
          style={{ background: '#FFFFFF', border: `1px solid ${C.border}` }}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl" style={{ background: C.surface }} />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-40 rounded" style={{ background: C.border }} />
              <div className="h-2.5 w-24 rounded" style={{ background: C.surface }} />
            </div>
            <div className="h-5 w-16 rounded-full" style={{ background: C.surface }} />
          </div>
          <div className="mt-4 space-y-2">
            <div className="h-3 w-full rounded" style={{ background: C.surface }} />
            <div className="h-3 w-3/4 rounded" style={{ background: C.surface }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function InboxPage() {
  const { messages, loading, error, unreadCount, markRead, markAllRead, reload } =
    useSupportMessages({ max: 100 });
  const [filter, setFilter] = useState('all');
  const [markingAll, setMarkingAll] = useState(false);

  const filtered = filter === 'unread'
    ? messages.filter((message) => !message.readAt)
    : messages;
  const readCount = messages.length - unreadCount;

  const handleMarkRead = async (messageId) => {
    const ok = await markRead(messageId);
    if (!ok) toast.error('Could not mark the message as read. Try again.');
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const ok = await markAllRead();
      if (ok) toast.success('All messages marked as read');
      else toast.error('Could not mark messages as read. Try again.');
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-[#F5F5F5] animate-fade-in">
      <div className="max-w-4xl mx-auto px-4 py-6 md:py-10 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-heading text-2xl md:text-3xl font-extrabold uppercase tracking-wide" style={{ color: C.text }}>
              Messages from eHub
            </h1>
            <p className="text-sm mt-1 max-w-2xl" style={{ color: C.textMuted }}>
              Updates sent to you by eHub Market Support. Unread messages are highlighted; reply on WhatsApp if you need help.
            </p>
          </div>
          <span
            className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold shrink-0"
            style={
              unreadCount > 0
                ? { background: C.yellow, color: '#111111', border: `1px solid ${C.yellowBorder}` }
                : { background: '#FFFFFF', color: C.textMuted, border: `1px solid ${C.border}` }
            }
          >
            <Inbox size={15} />
            {unreadCount > 0 ? `${unreadCount} unread` : 'All read'}
          </span>
        </div>

        <div
          className="mt-5 rounded-2xl p-4 sm:p-5"
          style={{ background: '#FFFFFF', border: `1px solid ${C.border}`, boxShadow: '0 6px 20px rgba(0,20,80,0.05)' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFilter('all')}
                aria-pressed={filter === 'all'}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors"
                style={
                  filter === 'all'
                    ? { background: C.blue, color: '#FFFFFF', border: `1px solid ${C.blue}` }
                    : { background: '#FFFFFF', color: C.textMuted, border: `1px solid ${C.border}` }
                }
              >
                All
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold"
                  style={
                    filter === 'all'
                      ? { background: 'rgba(255,255,255,0.22)', color: '#FFFFFF' }
                      : { background: C.surface, color: C.textMuted }
                  }
                >
                  {messages.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                aria-pressed={filter === 'unread'}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors"
                style={
                  filter === 'unread'
                    ? { background: C.blue, color: '#FFFFFF', border: `1px solid ${C.blue}` }
                    : { background: '#FFFFFF', color: C.textMuted, border: `1px solid ${C.border}` }
                }
              >
                Unread
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold"
                  style={
                    filter === 'unread'
                      ? { background: 'rgba(255,255,255,0.22)', color: '#FFFFFF' }
                      : { background: C.yellow, color: '#111111' }
                  }
                >
                  {unreadCount}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={markingAll}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold disabled:opacity-60"
                  style={{ background: '#FFFFFF', color: C.text, border: `1px solid ${C.border}` }}
                >
                  {markingAll ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  {markingAll ? 'Marking...' : 'Mark all as read'}
                </button>
              )}
              <ReplyToSupportButton className="w-full sm:w-auto" />
            </div>
          </div>
          <p className="mt-3 text-[11px]" style={{ color: C.textMuted }}>
            {readCount} read {readCount === 1 ? 'message' : 'messages'} - reply to support opens WhatsApp only, there is no chat here.
          </p>
        </div>

        <div className="mt-5 min-w-0">
          {loading ? (
            <InboxSkeleton />
          ) : error ? (
            <div
              className="rounded-2xl px-5 py-8 text-center"
              style={{ background: C.redBg, border: `1px solid ${C.redBorder}` }}
            >
              <p className="text-sm font-bold" style={{ color: C.red }}>{error}</p>
              <button
                type="button"
                onClick={reload}
                className="mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
                style={{ background: C.blue }}
              >
                <RefreshCw size={14} /> Try again
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div
              className="rounded-2xl px-5 py-12 text-center"
              style={{ background: '#FFFFFF', border: `1px solid ${C.border}` }}
            >
              <div
                className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
                style={{ background: C.blueSoft, color: C.blue }}
              >
                <Inbox size={22} />
              </div>
              <h2 className="text-sm font-extrabold" style={{ color: C.text }}>
                {messages.length === 0
                  ? 'No messages from eHub yet'
                  : 'No unread messages'}
              </h2>
              <p className="text-xs mt-1 max-w-sm mx-auto leading-relaxed" style={{ color: C.textMuted }}>
                {messages.length === 0
                  ? 'When eHub Market Support sends you an update about an order or your account, it will appear here.'
                  : 'You have read every message from eHub Market Support.'}
              </p>
              {messages.length > 0 && filter === 'unread' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="mt-4 inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-xs font-bold text-white"
                  style={{ background: C.blue }}
                >
                  View all messages
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((message) => (
                <SupportMessageCard
                  key={message.id}
                  message={message}
                  onMarkRead={handleMarkRead}
                  showOrderLink
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
