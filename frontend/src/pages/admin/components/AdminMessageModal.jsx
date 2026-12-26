import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { Loader2, MessageCircle, Send, X } from 'lucide-react';
import { sendAdminMessage } from '../../../services/adminMessagingService';

const MAX_MESSAGE_LENGTH = 500;

const LIGHT = {
  overlay: 'rgba(0,20,80,0.62)',
  bg: '#FFFFFF',
  text: '#111827',
  muted: '#6B7280',
  border: '#E5E7EB',
  surface: '#F9FAFB',
  accent: '#003BFF',
  accentSoft: '#EFF4FF',
  accentBorder: '#C7D7FF',
  yellow: '#FFF100',
  yellowBorder: '#F5E600',
  danger: '#B91C1C',
  dangerBg: '#FEF2F2',
  dangerBorder: '#FECACA',
};

const DARK = {
  overlay: 'rgba(0,6,30,0.72)',
  bg: '#001E7A',
  text: '#FFFFFF',
  muted: 'rgba(255,255,255,0.6)',
  border: 'rgba(255,255,255,0.12)',
  surface: 'rgba(255,255,255,0.06)',
  accent: '#003BFF',
  accentSoft: 'rgba(0,59,255,0.2)',
  accentBorder: 'rgba(0,59,255,0.55)',
  yellow: '#FFF100',
  yellowBorder: '#FFF100',
  danger: '#FCA5A5',
  dangerBg: 'rgba(220,38,38,0.14)',
  dangerBorder: 'rgba(248,113,113,0.35)',
};

const TEMPLATES = [
  'Please confirm you received the account.',
  'Please share the login details with the buyer now.',
  'Your payout has been sent.',
];

const ROLE_LABEL = {
  buyer: 'Buyer',
  seller: 'Seller',
};

function cleanParties(parties = []) {
  return (Array.isArray(parties) ? parties : [])
    .filter((party) => party && party.uid && (party.role === 'buyer' || party.role === 'seller'))
    .map((party) => ({
      role: party.role,
      uid: String(party.uid),
      name: party.name || party.username || party.email || ROLE_LABEL[party.role],
      username: party.username || '',
      email: party.email || '',
    }));
}

function displayNameOf(party) {
  if (!party) return '';
  const handle = party.username ? `@${String(party.username).replace(/^@/, '')}` : '';
  if (party.name && handle && party.name !== party.username) return `${party.name} (${handle})`;
  return party.name || handle || party.email || '';
}

/**
 * Shared "Message" composer for both admin dashboards. Sends through
 * POST /api/admin/messages as eHub Market Support: an Inbox message, an
 * in-app notification, a web push and a Resend email. Messages are capped at
 * 500 characters and the backend rate-limits each admin to 20 per hour.
 */
export default function AdminMessageModal({
  theme = 'light',
  parties = [],
  initialRole = 'buyer',
  orderId = '',
  orderTitle = '',
  onClose,
  onSent,
}) {
  const C = theme === 'dark' ? DARK : LIGHT;
  const options = useMemo(() => cleanParties(parties), [parties]);
  const firstRole = options.some((party) => party.role === initialRole)
    ? initialRole
    : options[0]?.role || initialRole;

  const [role, setRole] = useState(firstRole);
  const [orderRef, setOrderRef] = useState(orderId ? String(orderId) : '');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const recipient = options.find((party) => party.role === role) || options[0] || null;

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !sending) onClose?.();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, sending]);

  const cleanBody = body.trim();
  const overLimit = body.length > MAX_MESSAGE_LENGTH;
  const canSend = Boolean(recipient) && cleanBody.length > 0 && !overLimit && !sending;

  const handleSend = async () => {
    if (!recipient) {
      setError('Choose a buyer or seller to message.');
      return;
    }
    if (!cleanBody) {
      setError('Write a message before sending.');
      return;
    }
    if (overLimit) {
      setError(`Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
      return;
    }

    setSending(true);
    setError('');
    try {
      const payload = await sendAdminMessage({
        toUid: recipient.uid,
        recipientRole: role,
        orderId: orderRef.trim(),
        body: cleanBody,
      });
      if (payload && payload.success === false) {
        throw new Error(payload.error || 'Message was not sent.');
      }
      toast.success(`Message sent to ${recipient.name || ROLE_LABEL[role]}`);
      onSent?.(payload);
      onClose?.();
    } catch (err) {
      setError(
        err?.response?.data?.error ||
          err?.message ||
          'Could not send the message. Try again.'
      );
    } finally {
      setSending(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[96] flex items-end sm:items-center sm:justify-center sm:p-4"
      style={{ background: C.overlay, backdropFilter: 'blur(3px)' }}
      onMouseDown={() => { if (!sending) onClose?.(); }}
      role="presentation"
    >
      <div
        className="w-full sm:max-w-lg flex flex-col rounded-t-2xl sm:rounded-2xl max-h-[92vh] min-w-0"
        style={{
          background: C.bg,
          border: `1px solid ${C.border}`,
          boxShadow: '0 24px 70px rgba(0,10,40,0.4)',
        }}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Message buyer or seller"
      >
        <div
          className="flex items-start justify-between gap-3 px-4 sm:px-5 py-4 shrink-0"
          style={{ borderBottom: `1px solid ${C.border}` }}
        >
          <div className="flex items-start gap-3 min-w-0">
            <span
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: C.accentSoft, color: C.accent }}
            >
              <MessageCircle size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold break-words" style={{ color: C.text }}>
                Message {recipient ? ROLE_LABEL[role].toLowerCase() : 'buyer or seller'}
              </h2>
              <p className="text-xs mt-0.5 break-words" style={{ color: C.muted }}>
                Sent as eHub Market Support by Inbox, push and email.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { if (!sending) onClose?.(); }}
            disabled={sending}
            className="p-2 rounded-lg shrink-0 disabled:opacity-50"
            style={{ background: C.surface, color: C.muted, border: `1px solid ${C.border}` }}
            aria-label="Close message composer"
          >
            <X size={17} />
          </button>
        </div>

        <div className="overflow-y-auto px-4 sm:px-5 py-4 flex-1 min-w-0 space-y-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: C.muted }}>
              Recipient
            </p>
            {options.length === 0 ? (
              <p
                className="mt-2 rounded-xl px-3 py-2.5 text-xs font-semibold"
                style={{ background: C.dangerBg, border: `1px solid ${C.dangerBorder}`, color: C.danger }}
              >
                No buyer or seller account is linked to this record, so it cannot be messaged.
              </p>
            ) : (
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {options.map((party) => {
                  const active = party.role === role;
                  return (
                    <button
                      key={`${party.role}-${party.uid}`}
                      type="button"
                      onClick={() => setRole(party.role)}
                      disabled={sending}
                      aria-pressed={active}
                      className="rounded-xl px-3 py-2.5 text-left transition-colors disabled:opacity-60 min-w-0"
                      style={
                        active
                          ? {
                              background: C.accentSoft,
                              border: `1.5px solid ${C.accent}`,
                              color: C.text,
                            }
                          : {
                              background: 'transparent',
                              border: `1px solid ${C.border}`,
                              color: C.text,
                            }
                      }
                    >
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                        style={
                          active
                            ? { background: C.accent, color: '#FFFFFF' }
                            : { background: C.surface, color: C.muted }
                        }
                      >
                        {ROLE_LABEL[party.role]}
                      </span>
                      <span className="mt-1 block text-sm font-bold truncate">
                        {party.name || ROLE_LABEL[party.role]}
                      </span>
                      <span className="block text-[11px] truncate" style={{ color: C.muted }}>
                        {displayNameOf(party) || party.email || 'eHub Market account'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="admin-message-order-ref"
              className="text-[11px] font-bold uppercase tracking-[0.14em]"
              style={{ color: C.muted }}
            >
              Order reference (optional)
            </label>
            <input
              id="admin-message-order-ref"
              type="text"
              value={orderRef}
              onChange={(event) => setOrderRef(event.target.value)}
              disabled={sending}
              maxLength={128}
              placeholder="Paste an order ID, or leave blank for a general message"
              className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm outline-none disabled:opacity-60"
              style={{
                background: C.surface,
                border: `1px solid ${C.border}`,
                color: C.text,
              }}
            />
            {orderTitle && (
              <p className="mt-1 text-[11px] break-words" style={{ color: C.muted }}>
                {orderTitle}
              </p>
            )}
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: C.muted }}>
              Quick templates
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {TEMPLATES.map((template) => (
                <button
                  key={template}
                  type="button"
                  onClick={() => setBody(template)}
                  disabled={sending}
                  className="rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-60 text-left"
                  style={{
                    background: C.accentSoft,
                    border: `1px solid ${C.accentBorder}`,
                    color: C.accent,
                  }}
                >
                  {template}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-message-body"
              className="text-[11px] font-bold uppercase tracking-[0.14em]"
              style={{ color: C.muted }}
            >
              Message
            </label>
            <textarea
              id="admin-message-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={sending}
              rows={5}
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder="Write a short message. Never ask for passwords or payment outside eHub."
              className="mt-2 w-full rounded-xl p-3 text-sm leading-relaxed outline-none resize-y disabled:opacity-60"
              style={{
                background: C.surface,
                border: `1px solid ${overLimit ? C.dangerBorder : C.border}`,
                color: C.text,
              }}
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px]" style={{ color: C.muted }}>
              <span>Shown as eHub Market Support</span>
              <span style={{ color: overLimit ? C.danger : C.muted }}>
                {body.length}/{MAX_MESSAGE_LENGTH}
              </span>
            </div>
          </div>

          {error && (
            <p
              className="rounded-xl px-3 py-2 text-xs font-bold break-words"
              style={{ background: C.dangerBg, border: `1px solid ${C.dangerBorder}`, color: C.danger }}
              role="alert"
            >
              {error}
            </p>
          )}
        </div>

        <div
          className="px-4 sm:px-5 py-4 shrink-0 flex flex-col-reverse sm:flex-row gap-2"
          style={{ borderTop: `1px solid ${C.border}` }}
        >
          <button
            type="button"
            onClick={() => { if (!sending) onClose?.(); }}
            disabled={sending}
            className="flex-1 rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-50"
            style={{ background: 'transparent', color: C.text, border: `1px solid ${C.border}` }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={!canSend}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-50"
            style={{ background: C.accent, color: '#FFFFFF' }}
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            {sending ? 'Sending...' : 'Send message'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
