const THEMES = {
  light: {
    card: '#FFFFFF',
    border: '#E5E7EB',
    heading: '#6B7280',
    text: '#111827',
    secondary: '#4B5563',
    muted: '#6B7280',
    thumbBg: '#FFFFFF',
    thumbBorder: '#E5E7EB',
  },
  dark: {
    card: 'rgba(0,8,35,0.4)',
    border: 'rgba(255,255,255,0.12)',
    heading: 'rgba(255,255,255,0.55)',
    text: '#FFFFFF',
    secondary: 'rgba(255,255,255,0.82)',
    muted: 'rgba(255,255,255,0.5)',
    thumbBg: 'rgba(0,8,35,0.55)',
    thumbBorder: 'rgba(255,255,255,0.14)',
  },
};

function defaultFormatTime(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  const date = new Date(typeof value === 'object' && typeof value.toDate === 'function' ? value.toDate() : value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Dispute evidence shown side by side on order detail views: buyer screenshots
 * on the left and the seller's replies (text + reply screenshots) on the right.
 * Stacks on small screens so admin views never scroll horizontally.
 */
export default function DisputeEvidenceColumns({
  evidence = [],
  replies = [],
  theme = 'light',
  formatTime = defaultFormatTime,
  className = '',
}) {
  const buyerShots = Array.isArray(evidence) ? evidence.filter(Boolean) : [];
  const sellerReplies = Array.isArray(replies) ? replies.filter(Boolean) : [];
  const hasEvidence = buyerShots.length > 0;
  const hasReplies = sellerReplies.length > 0;
  if (!hasEvidence && !hasReplies) return null;

  const c = THEMES[theme] || THEMES.light;
  const both = hasEvidence && hasReplies;

  return (
    <div
      className={`${both ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 items-start' : 'space-y-3'} min-w-0 ${className}`}
    >
      {hasEvidence && (
        <div
          className="min-w-0 rounded-lg p-3"
          style={{ background: c.card, border: `1px solid ${c.border}` }}
        >
          <p
            className="text-[10px] font-bold uppercase tracking-[0.12em]"
            style={{ color: c.heading }}
          >
            Buyer screenshots ({buyerShots.length})
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {buyerShots.map((url, index) => (
              <a
                key={`${url}-${index}`}
                href={url}
                target="_blank"
                rel="noreferrer"
                className="block w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden shrink-0"
                style={{ border: `1px solid ${c.thumbBorder}`, background: c.thumbBg }}
                aria-label={`Open buyer evidence screenshot ${index + 1}`}
              >
                <img
                  src={url}
                  alt={`Buyer evidence ${index + 1}`}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </a>
            ))}
          </div>
        </div>
      )}

      {hasReplies && (
        <div
          className="min-w-0 rounded-lg p-3"
          style={{ background: c.card, border: `1px solid ${c.border}` }}
        >
          <p
            className="text-[10px] font-bold uppercase tracking-[0.12em]"
            style={{ color: c.heading }}
          >
            Seller replies ({sellerReplies.length})
          </p>
          <div className="mt-2 space-y-2">
            {sellerReplies.map((reply, index) => {
              const shots = Array.isArray(reply.evidence) ? reply.evidence.filter(Boolean) : [];
              return (
                <div key={reply.id || index} className="min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-[11px] font-bold" style={{ color: c.text }}>
                      {reply.name || 'Seller'}
                    </p>
                    <p className="text-[10px]" style={{ color: c.muted }}>
                      {formatTime(reply.at)}
                    </p>
                  </div>
                  <p
                    className="text-xs mt-0.5 whitespace-pre-wrap break-words"
                    style={{ color: c.secondary }}
                  >
                    {reply.message}
                  </p>
                  {shots.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {shots.map((url, evidenceIndex) => (
                        <a
                          key={`${url}-${evidenceIndex}`}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="block w-14 h-14 rounded-lg overflow-hidden shrink-0"
                          style={{ border: `1px solid ${c.thumbBorder}`, background: c.thumbBg }}
                          aria-label={`Open seller reply screenshot ${evidenceIndex + 1}`}
                        >
                          <img
                            src={url}
                            alt={`Seller reply screenshot ${evidenceIndex + 1}`}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
