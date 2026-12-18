import { MessageCircle } from 'lucide-react';
import { ADMIN_WHATSAPP_URL, encodeWhatsAppText } from '../../utils/whatsapp';

/**
 * The single reply channel for support messages: opens WhatsApp with the
 * admin number. There is no in-app chat or reply composer for eHub support.
 */
export default function ReplyToSupportButton({
  orderId = '',
  orderShortId = '',
  className = '',
}) {
  const shortId = orderShortId
    ? String(orderShortId).toUpperCase()
    : orderId
      ? String(orderId).slice(0, 8).toUpperCase()
      : '';
  const message = shortId
    ? `Hi eHub Market Support, I'm replying to your message about order #${shortId}.`
    : "Hi eHub Market Support, I'm replying to your message in my eHub Inbox.";
  const href = `${ADMIN_WHATSAPP_URL}?text=${encodeWhatsAppText(message)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-opacity hover:opacity-90 ${className}`}
      style={{ background: '#25D366', color: '#FFFFFF' }}
    >
      <MessageCircle size={16} />
      Reply to support
    </a>
  );
}
