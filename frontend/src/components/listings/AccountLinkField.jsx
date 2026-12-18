import {
  ACCOUNT_LINK_TYPES,
  accountLinkTypeLabel,
  normalizeAccountLinkType,
  requiresUnlinkAcknowledgment,
} from '../../utils/handover';

/**
 * Required "How is this account linked?" selector. Any answer other than
 * "Konami ID only" requires the seller to tick the promise to unlink the
 * account before handover — Firestore rules enforce the same pair.
 */
export default function AccountLinkField({
  value,
  onChange,
  unlinkAcknowledged = false,
  onUnlinkChange,
  error = '',
  checkboxError = '',
  compact = false,
}) {
  const normalized = normalizeAccountLinkType(value);
  const needsUnlink = requiresUnlinkAcknowledgment(normalized);
  const label = accountLinkTypeLabel(normalized);

  return (
    <div>
      <label
        className={`block font-heading font-bold uppercase tracking-wider mb-2 ${
          compact ? 'text-sm' : 'text-sm'
        }`}
        style={{ color: '#111111' }}
      >
        How is this account linked?
      </label>
      <p className="text-xs mb-3" style={{ color: '#6B7280' }}>
        Choose the service this eFootball account is linked to. Buyers see this on the listing so they know what to expect at handover.
      </p>

      <div
        className="grid grid-cols-2 sm:grid-cols-3 gap-2"
        role="radiogroup"
        aria-label="How is this account linked?"
      >
        {ACCOUNT_LINK_TYPES.map((type) => {
          const selected = normalized === type.value;
          return (
            <button
              key={type.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(type.value)}
              className="min-h-[44px] px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-all"
              style={{
                borderColor: selected ? '#003BFF' : '#E0E0E0',
                background: selected ? 'rgba(0,59,255,0.05)' : '#FFFFFF',
                boxShadow: selected ? '0 0 0 1px #003BFF' : 'none',
                color: selected ? '#003BFF' : '#111111',
              }}
            >
              {type.label}
            </button>
          );
        })}
      </div>

      {error && (
        <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{error}</p>
      )}

      {needsUnlink && (
        <div className="mt-3 rounded-xl border border-konami-mid-gray bg-white p-3">
          <label className="flex items-start gap-2.5 text-sm text-konami-text cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(unlinkAcknowledged)}
              onChange={(e) => onUnlinkChange?.(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              <span className="font-semibold">I will unlink this account before handover.</span>
              <span className="block text-xs mt-0.5" style={{ color: '#6B7280' }}>
                This account is linked to {label}. Unlink it inside eFootball before you share the login so the buyer can link their own Google Play, Apple or Facebook account.
              </span>
            </span>
          </label>
          {checkboxError && (
            <p className="text-xs mt-2" style={{ color: '#C8102E' }}>{checkboxError}</p>
          )}
        </div>
      )}
    </div>
  );
}
