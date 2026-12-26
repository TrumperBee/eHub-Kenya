import { useState, useEffect, useRef } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useOrder } from '../../hooks/useOrders';
import { ORDER_STATUS } from '../../utils/constants';
import { formatKES, formatDate } from '../../utils/formatters';
import { canViewOrder } from '../../utils/orderAccess';
import {
  submitDelivery,
  shareLoginDetails,
  markBuyerLoggedIn,
  markBuyerChangedCredentials,
  markHandoverDone,
  confirmHandover,
  reportHandoverProblem,
  replyToOrderDispute,
  uploadDisputeEvidence,
  verifyOrderPayment,
} from '../../services/paymentService';
import { subscribeToDeliveries } from '../../services/ordersService';
import {
  buyerCanChangeCredentials,
  buyerCanConfirm,
  buyerCanMarkLoggedIn,
  buyerCanReportProblem,
  canonicalStatus,
  isPaidStatus,
  sellerCanMarkHandoverDone,
  sellerCanShareLogin,
} from '../../utils/orderMachine';
import { buyerGuide, sellerGuide } from '../../utils/orderGuide';
import {
  DISPUTE_REASON_OPTIONS,
  EVIDENCE_ACCEPT,
  HANDOVER_STAGES,
  HANDOVER_STAGE_LABELS,
  MAX_DISPUTE_EVIDENCE,
  MAX_EVIDENCE_FILE_MB,
  accountLinkTypeLabel,
  hasHandoverDone,
  hasReachedStage,
  normalizeHandoverStage,
  requiresUnlinkAcknowledgment,
  stageActor,
  stageIndex,
  stageTimestampMs,
  toMillis,
} from '../../utils/handover';
import OrderStatePanel from '../../components/orders/OrderStatePanel';
import ContextHint from '../../components/common/ContextHint';
import ChatWindow from '../../components/chat/ChatWindow';
import OrderSupportMessages from '../../components/support/OrderSupportMessages';
import ReviewForm from '../../components/reviews/ReviewForm';
import {
  Shield, CheckCircle, Check, Mail, KeyRound, Eye, EyeOff, Copy,
  Send, Upload, AlertTriangle, Lock, ShoppingBag, Loader, RefreshCw,
  Star, X, Clock, ImagePlus,
} from 'lucide-react';
import {
  buildBuyerContactUrl,
  buildSellerContactUrl,
  canShowDirectContact,
  ADMIN_WHATSAPP_URL,
  encodeWhatsAppText,
} from '../../utils/whatsapp';
import toast from 'react-hot-toast';

const PAYMENT_STATUS = {
  paid:     { label: 'Paid',     color: 'text-green-600' },
  pending:  { label: 'Pending',  color: 'text-yellow-600' },
  abandoned:{ label: 'Abandoned', color: 'text-gray-500' },
  confirming: { label: 'Confirming…', color: 'text-blue-600' },
};

const VERIFICATION_WINDOW_MS = 30 * 60 * 1000;

const formatDateTime = (value) => {
  const ms = toMillis(value);
  if (ms == null) return '';
  return new Intl.DateTimeFormat('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
};

const disputeReasonLabel = (value) => {
  const key = String(value || '').trim().toLowerCase();
  const match = DISPUTE_REASON_OPTIONS.find((option) => option.value === key);
  return match ? match.label : String(value || '').trim() || 'Problem reported';
};

/**
 * Local mirror of the server's 30-minute window check. Kept as a plain helper
 * so the page can disable the report button before the backend would reject it.
 */
function isDisputeWindowExpired(order) {
  const startedMs =
    toMillis(order?.verificationStartedAt) ??
    toMillis(order?.credentialsRevealedAt) ??
    stageTimestampMs(order, 'handover_done');
  if (startedMs == null) return false;
  return Date.now() >= startedMs + VERIFICATION_WINDOW_MS;
}

function DeniedScreen() {
  return (
    <div className="pt-16 min-h-screen bg-konami-light-gray flex items-center justify-center px-4">
      <div className="card p-10 max-w-md w-full text-center">
        <div className="w-14 h-14 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
          <Lock size={24} className="text-konami-red" />
        </div>
        <h1 className="font-heading text-xl font-bold text-konami-text mb-2">Not Authorized</h1>
        <p className="text-sm text-konami-text-muted mb-6">
          You are not authorized to view this order. Orders can only be accessed by the buyer, the seller, or eHub support.
        </p>
        <Link to="/orders" className="btn-primary inline-flex items-center gap-2 text-sm">
          Go to My Orders
        </Link>
      </div>
    </div>
  );
}

function NotFoundScreen() {
  return (
    <div className="pt-16 min-h-screen bg-konami-light-gray flex items-center justify-center px-4">
      <div className="card p-10 max-w-md w-full text-center">
        <div className="w-14 h-14 rounded-full bg-konami-light-gray flex items-center justify-center mx-auto mb-4">
          <ShoppingBag size={24} className="text-konami-text-muted" />
        </div>
        <h1 className="font-heading text-xl font-bold text-konami-text mb-2">Order Not Found</h1>
        <p className="text-sm text-konami-text-muted mb-6">
          We could not find this order. It may have been removed, or the link may be incorrect.
        </p>
        <div className="flex flex-col gap-2">
          <Link to="/orders" className="btn-primary inline-flex items-center justify-center gap-2 text-sm">
            My Orders
          </Link>
          <Link to="/browse" className="btn-outline text-sm text-center">
            Browse Listings
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * 30-minute buyer inspection window. It starts ONLY when the seller taps
 * "Handover done" (backend writes verificationStartedAt / verificationDeadline)
 * and is never restarted or extended. Legacy orders keep their original
 * credentialsRevealedAt boundaries.
 */
function VerificationCountdown({ order, paused = false, audience = 'buyer' }) {
  // eslint-disable-next-line react-hooks/purity -- initial clock value; refined on mount
  const [nowMs, setNowMs] = useState(Date.now());
  // Isolated 1-second tick so only this box re-renders, never the page/chat.
  // Paused while the buyer opens the confirm dialog or the report form.
  useEffect(() => {
    if (paused) return undefined;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [paused]);

  const storedDeadlineMs = toMillis(order?.verificationDeadline);
  const startedMs =
    toMillis(order?.verificationStartedAt) ??
    toMillis(order?.credentialsRevealedAt) ??
    stageTimestampMs(order, 'handover_done');
  const deadlineMs =
    storedDeadlineMs != null && startedMs != null
      ? Math.max(storedDeadlineMs, startedMs + VERIFICATION_WINDOW_MS)
      : storedDeadlineMs ?? (startedMs != null ? startedMs + VERIFICATION_WINDOW_MS : null);

  // No seller "Handover done" tap yet: the clock has not started.
  if (startedMs == null || deadlineMs == null) return null;

  const remainingMs = Math.max(0, deadlineMs - nowMs);
  const expired = remainingMs === 0;
  const urgent = !expired && remainingMs <= 5 * 60 * 1000;
  const totalSeconds = Math.floor(remainingMs / 1000);
  const countdown = `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(
    totalSeconds % 60
  ).padStart(2, '0')}`;
  const urgentStyles = expired || urgent;
  const isSellerView = audience === 'seller';

  return (
    <div
      className={`rounded-xl p-4 border w-full ${
        urgentStyles ? 'border-konami-red bg-konami-red/5' : 'border-[#FFF100]/40 bg-[#FFF100]/5'
      }`}
    >
      <div className="flex items-start gap-2">
        <Clock
          size={16}
          className={`shrink-0 mt-0.5 ${urgentStyles ? 'text-konami-red' : 'text-[#8A7D00]'}`}
        />
        <div className="flex-1 min-w-0">
          {expired ? (
            <p className="font-heading text-sm font-extrabold uppercase tracking-wide text-konami-red">
              {isSellerView
                ? 'Check window ended — completing the order and queuing your payout'
                : 'Check window ended — payment is being released to the seller'}
            </p>
          ) : (
            <>
              <p
                className={`font-heading text-2xl font-extrabold tabular-nums tracking-wide ${
                  urgent ? 'text-konami-red' : 'text-konami-text'
                }`}
              >
                {countdown}
              </p>
              <p className="text-xs text-konami-text-dim mt-1">
                {isSellerView
                  ? 'The buyer has this long to check the account and confirm or report a problem.'
                  : 'Check the account now. Confirm, all good, or report a problem before this timer ends.'}
              </p>
            </>
          )}
          <p className={`text-xs mt-1 ${urgentStyles ? 'text-konami-red' : 'text-konami-text-dim'}`}>
            {isSellerView
              ? 'If the buyer reports a problem the window stops and eHub support reviews the case.'
              : 'Payment releases automatically when this timer ends unless you report a problem.'}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Optional on-site login details shared by the seller. Read-only for the buyer;
 * revealing the password here never starts or restarts the 30-minute window.
 */
function CredentialsList({ deliveries }) {
  const [reveal, setReveal] = useState(false);
  const latest = deliveries && deliveries.length > 0 ? deliveries[0] : null;

  const copyValue = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied to clipboard`);
    } catch {
      toast.error(`Could not copy the ${label.toLowerCase()} automatically — long-press or tap it to select and copy manually.`);
    }
  };

  if (!latest) return null;

  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs text-konami-text-muted mb-1 flex items-center gap-1.5">
          <Mail size={13} /> Account Email
        </p>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 px-3 py-2.5 bg-konami-light-gray border border-konami-mid-gray rounded-xl text-sm text-konami-text break-all">
            {latest.accountEmail}
          </div>
          <button
            type="button"
            onClick={() => copyValue(latest.accountEmail, 'Email')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-konami-blue bg-white px-3 py-1.5 text-xs font-medium text-konami-blue transition-colors hover:bg-konami-blue hover:text-white"
            aria-label="Copy account email"
          >
            <Copy size={14} /> Copy
          </button>
        </div>
      </div>

      <div>
        <p className="text-xs text-konami-text-muted mb-1 flex items-center gap-1.5">
          <KeyRound size={13} /> Account Password
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-0 px-3 py-2.5 bg-konami-light-gray border border-konami-mid-gray rounded-xl text-sm text-konami-text break-all font-mono">
            {reveal ? latest.accountPassword : '••••••••••••'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {reveal && (
              <button
                onClick={() => copyValue(latest.accountPassword, 'Password')}
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg border border-konami-blue bg-white px-3 py-1.5 text-xs font-medium text-konami-blue transition-colors hover:bg-konami-blue hover:text-white"
                aria-label="Copy account password"
              >
                <Copy size={14} /> Copy
              </button>
            )}
            <button
              onClick={() => setReveal((value) => !value)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-konami-blue bg-white px-3 py-1.5 text-xs font-medium text-konami-blue transition-colors hover:bg-konami-blue hover:text-white"
              aria-label={reveal ? 'Hide password' : 'Reveal password'}
            >
              {reveal ? <EyeOff size={14} /> : <Eye size={14} />}
              {reveal ? 'Hide' : 'Reveal'}
            </button>
          </div>
        </div>
      </div>

      <p className="text-xs text-konami-text-muted flex items-start gap-1.5">
        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
        Change the email and password as soon as you log in. These details are stored privately on this order — never in the public chat or reviews.
      </p>
    </div>
  );
}

const WHATSAPP_GLYPH_PATH =
  'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z';

function WhatsAppGlyph({ size = 18, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d={WHATSAPP_GLYPH_PATH} />
    </svg>
  );
}

function AdminWhatsAppIcon() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
      <circle cx="18" cy="18" r="18" fill="#25D366" />
      <g transform="translate(6 6)" fill="#FFFFFF">
        <path d={WHATSAPP_GLYPH_PATH} />
      </g>
    </svg>
  );
}

// Always-visible admin contact. Deliberately not tied to order status or role:
// buyers and sellers must be able to reach admin at any point in the order.
function AdminWhatsAppButton({ orderId = '', listingTitle = '' } = {}) {
  const id = String(orderId || '').trim();
  const title = String(listingTitle || '').trim();
  const text = id
    ? `Hi eHub Support, I need help with order ${id}${title ? ` (${title})` : ''}.`
    : 'Hi eHub Support, I need help with my eHub Market order.';
  const href = `${ADMIN_WHATSAPP_URL}?text=${encodeWhatsAppText(text)}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with Admin on WhatsApp"
      className="flex items-center gap-3 bg-white border border-konami-mid-gray rounded-xl p-3 hover:bg-konami-light-gray transition-colors"
    >
      <AdminWhatsAppIcon />
      <span className="flex-1 text-sm font-semibold text-konami-text">
        Chat with Admin on WhatsApp
      </span>
    </a>
  );
}

/**
 * Direct buyer <-> seller contact. Only rendered once payment is confirmed —
 * never before, and never on listings or public APIs. The number comes from the
 * snapshot the backend writes onto the order at payment time.
 */
function DirectContactSection({ order, isBuyer, isSeller }) {
  const allowed = canShowDirectContact(canonicalStatus(order?.status));
  const isParticipant = Boolean(isBuyer || isSeller);

  if (!allowed || !isParticipant) return null;

  const contactValue = isBuyer
    ? order.sellerWhatsapp || order.sellerPhone || ''
    : order.buyerWhatsapp || order.buyerPhone || order.phone || order.paymentPhone || '';

  const href = isBuyer
    ? buildBuyerContactUrl({
        sellerWhatsapp: contactValue,
        orderId: order.id,
        listingTitle: order.listingTitle,
      })
    : buildSellerContactUrl({
        buyerPhone: contactValue,
        orderId: order.id,
        listingTitle: order.listingTitle,
      });

  // Buyer: no seller number means no section at all (never a broken button).
  if (isBuyer && !href) return null;

  return (
    <div className="bg-konami-blue-dark border border-white/10 rounded-xl p-4">
      <p className="text-xs text-white/60 uppercase tracking-wide">Direct Contact</p>
      <div className="mt-3">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={isBuyer ? 'Chat with Seller on WhatsApp' : 'Chat with Buyer on WhatsApp'}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#25D366] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1FBF5B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <WhatsAppGlyph size={18} className="shrink-0 text-white" />
            <span>{isBuyer ? 'Chat with Seller on WhatsApp' : 'Chat with Buyer on WhatsApp'}</span>
          </a>
        ) : (
          <p className="text-xs text-white/60">
            Buyer has not added a WhatsApp number yet. Use the admin button above to reach them through eHub.
          </p>
        )}
      </div>
    </div>
  );
}

/** Optional on-site login form: "Share the login here instead of WhatsApp". */
function SellerDeliveryForm({ order, onShared }) {
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [confirmOk, setConfirmOk] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const handleSubmit = async () => {
    if (!accountEmail.trim()) {
      setError('Enter the eFootball account email.');
      return;
    }
    if (!EMAIL_RE.test(accountEmail.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (!accountPassword.trim()) {
      setError('Enter the eFootball account password.');
      return;
    }
    if (!confirmOk) {
      setError('Confirm that these are the correct account login details.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await submitDelivery(order.id, {
        accountEmail: accountEmail.trim(),
        accountPassword,
      });
      toast.success('Login details shared with the buyer.');
      setAccountEmail('');
      setAccountPassword('');
      setConfirmOk(false);
      if (onShared) onShared();
    } catch (err) {
      console.error('Delivery submit error:', err);
      setError(err?.response?.data?.error || 'Failed to share the login details');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs text-konami-text-muted mb-1 flex items-center gap-1.5">
          <Mail size={13} /> eFootball Account Email
        </p>
        <input
          type="email"
          value={accountEmail}
          onChange={(e) => { setAccountEmail(e.target.value); setError(''); }}
          placeholder="The account email the buyer will use"
          className="w-full px-3 py-2.5 bg-konami-light-gray border border-konami-mid-gray rounded-xl text-konami-text text-sm outline-none focus:border-konami-blue transition-colors"
        />
      </div>

      <div>
        <p className="text-xs text-konami-text-muted mb-1 flex items-center gap-1.5">
          <KeyRound size={13} /> eFootball Account Password
        </p>
        <div className="relative">
          <input
            type={reveal ? 'text' : 'password'}
            value={accountPassword}
            onChange={(e) => { setAccountPassword(e.target.value); setError(''); }}
            placeholder="Account password"
            autoComplete="new-password"
            className="w-full px-3 py-2.5 pr-10 bg-konami-light-gray border border-konami-mid-gray rounded-xl text-konami-text text-sm outline-none focus:border-konami-blue transition-colors"
          />
          <button
            type="button"
            onClick={() => setReveal((value) => !value)}
            aria-label={reveal ? 'Hide password' : 'Reveal password'}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-konami-text-muted hover:text-konami-text transition-colors"
          >
            {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm text-konami-text-dim cursor-pointer">
        <input
          type="checkbox"
          checked={confirmOk}
          onChange={(e) => { setConfirmOk(e.target.checked); setError(''); }}
          className="mt-0.5"
        />
        I confirm that these are the correct login details for the eFootball account the buyer purchased.
      </label>

      {error && <p className="text-xs" style={{ color: '#C8102E' }}>{error}</p>}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={loading}
        className="btn-primary w-full text-sm py-3 flex items-center justify-center gap-2"
      >
        {loading ? <><Send size={16} className="animate-pulse" /> Sharing...</> : <><Upload size={16} /> Share Login Details</>}
      </button>

      <p className="text-xs text-konami-text-muted flex items-start gap-1.5">
        <Shield size={13} className="shrink-0 mt-0.5" />
        Optional. Most sellers share the login on WhatsApp. Details are delivered privately inside this order — never in public chat, URLs, or browser storage.
      </p>
    </div>
  );
}

/** Collapsible "How handover works" guide for the current party. */
function HandoverGuide({ role }) {
  const steps = role === 'seller'
    ? [
        'Share the login with the buyer on WhatsApp within 5 hours of payment.',
        'Konami emails the verification code to your email. Read it out when the buyer asks.',
        'Wait for the buyer to log in and change the email and password.',
        'Tap "Handover done". The buyer then has 30 minutes to check the account. Your payout is queued when they confirm or the window ends.',
      ]
    : [
        'Ask the seller for the login details on WhatsApp. The chat button appears once your payment is confirmed.',
        'If Konami asks for a code, the seller receives it by email and sends it to you.',
        'Log in, then change the email and password so the account is under your control.',
        'Tell the seller when you are done. They tap "Handover done", then you have 30 minutes to confirm or report a problem.',
      ];

  return (
    <details className="rounded-xl border border-konami-mid-gray bg-white p-4 group">
      <summary className="cursor-pointer text-sm font-bold text-konami-blue select-none">
        How handover works
      </summary>
      <ol className="mt-3 space-y-2 text-xs text-konami-text-dim list-decimal list-inside">
        {steps.map((step) => (
          <li key={step} className="leading-snug">{step}</li>
        ))}
      </ol>
    </details>
  );
}

/**
 * Handover stage tracker with timestamps and who tapped each stage. Buyer
 * stages are optional and never block the seller from tapping "Handover done".
 */
function HandoverTracker({ order }) {
  const currentStage = normalizeHandoverStage(order);
  const currentIndex = stageIndex(currentStage);

  return (
    <div className="card p-5">
      <h3 className="font-heading text-sm font-bold text-konami-text mb-4">Handover Progress</h3>
      <div className="relative">
        <div className="absolute left-[11px] top-2 bottom-2 w-0.5 bg-konami-mid-gray" />
        <div className="space-y-5">
          {HANDOVER_STAGES.map((stage, index) => {
            const atMs = stageTimestampMs(order, stage);
            const done = atMs != null;
            const skipped = !done && index < currentIndex;
            const current = !done && !skipped && index === currentIndex;
            const actor = stageActor(order, stage);
            const roleLabel = actor.role === 'seller' ? 'Seller' : actor.role === 'buyer' ? 'Buyer' : '';
            const actorLabel = actor.name || roleLabel;
            const optional = stage === 'buyer_logged_in' || stage === 'buyer_changed_credentials';

            return (
              <div key={stage} className="flex items-start gap-3 relative">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 z-10 ${
                    done ? 'bg-green-500' : current ? 'bg-konami-blue' : 'bg-konami-mid-gray'
                  }`}
                >
                  {done ? (
                    <Check size={13} className="text-white" strokeWidth={3} />
                  ) : (
                    <div className={`w-2 h-2 rounded-full ${current ? 'bg-white' : 'bg-konami-text-dim'}`} />
                  )}
                </div>
                <div className="flex-1 min-w-0 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-sm ${
                        done
                          ? 'text-konami-text font-semibold'
                          : current
                            ? 'text-konami-blue font-semibold'
                            : 'text-konami-text-muted'
                      }`}
                    >
                      {HANDOVER_STAGE_LABELS[stage]}
                    </span>
                    {optional && (
                      <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-konami-light-gray text-konami-text-muted">
                        Optional
                      </span>
                    )}
                    {skipped && (
                      <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-konami-light-gray text-konami-text-muted">
                        Skipped
                      </span>
                    )}
                  </div>
                  {done && (
                    <p className="text-xs text-konami-text-muted mt-0.5">
                      {formatDateTime(atMs)}
                      {actorLabel ? ` — ${actorLabel}${roleLabel && actor.name ? ` (${roleLabel})` : ''}` : ''}
                    </p>
                  )}
                  {current && (
                    <p className="text-xs text-konami-blue mt-0.5">Waiting on this step</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EvidenceThumbs({ urls }) {
  const list = Array.isArray(urls) ? urls.slice(0, MAX_DISPUTE_EVIDENCE) : [];
  if (list.length === 0) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      {list.map((url, index) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="block aspect-square rounded-lg overflow-hidden border border-konami-mid-gray bg-konami-light-gray"
          aria-label={`Open evidence screenshot ${index + 1}`}
        >
          <img
            src={url}
            alt={`Evidence screenshot ${index + 1}`}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        </a>
      ))}
    </div>
  );
}

/** Pick up to 3 screenshots (JPEG/PNG/WebP, 5MB each) before uploading. */
function ScreenshotPicker({ files, onChange, disabled = false }) {
  const [error, setError] = useState('');

  const allowedTypes = EVIDENCE_ACCEPT.split(',');

  const handleSelect = (event) => {
    const selected = Array.from(event.target.files || []);
    if (event.target) event.target.value = '';
    if (selected.length === 0) return;

    const remaining = MAX_DISPUTE_EVIDENCE - files.length;
    if (remaining <= 0) {
      setError(`Up to ${MAX_DISPUTE_EVIDENCE} screenshots are allowed.`);
      return;
    }
    if (selected.length > remaining) {
      setError(`You can add ${remaining} more screenshot${remaining === 1 ? '' : 's'}.`);
      return;
    }
    const invalidType = selected.find((file) => !allowedTypes.includes(file.type));
    if (invalidType) {
      setError('Screenshots must be JPEG, PNG, or WebP images.');
      return;
    }
    const tooLarge = selected.find((file) => file.size > MAX_EVIDENCE_FILE_MB * 1024 * 1024);
    if (tooLarge) {
      setError(`Each screenshot must be ${MAX_EVIDENCE_FILE_MB}MB or smaller.`);
      return;
    }
    setError('');
    onChange([...files, ...selected]);
  };

  const removeAt = (index) => {
    setError('');
    onChange(files.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-2">
      <label
        className={`flex items-center justify-center gap-2 w-full rounded-xl border-2 border-dashed px-3 py-3 text-sm font-semibold transition-colors ${
          disabled
            ? 'border-konami-mid-gray text-konami-text-muted cursor-not-allowed'
            : 'border-konami-mid-gray text-konami-blue cursor-pointer hover:border-konami-blue'
        }`}
      >
        <ImagePlus size={16} />
        Add screenshots ({files.length}/{MAX_DISPUTE_EVIDENCE})
        <input
          type="file"
          multiple
          accept={EVIDENCE_ACCEPT}
          onChange={handleSelect}
          disabled={disabled || files.length >= MAX_DISPUTE_EVIDENCE}
          className="hidden"
        />
      </label>

      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="flex items-center gap-2 rounded-lg border border-konami-mid-gray bg-konami-light-gray px-3 py-2"
            >
              <ImagePlus size={14} className="shrink-0 text-konami-text-muted" />
              <span className="flex-1 min-w-0 truncate text-xs text-konami-text">{file.name}</span>
              <span className="shrink-0 text-[11px] text-konami-text-muted">
                {(file.size / (1024 * 1024)).toFixed(1)}MB
              </span>
              <button
                type="button"
                onClick={() => removeAt(index)}
                disabled={disabled}
                aria-label={`Remove screenshot ${index + 1}`}
                className="shrink-0 w-6 h-6 rounded-full text-konami-text-muted hover:text-konami-red flex items-center justify-center disabled:opacity-60"
              >
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-[11px] text-konami-text-muted">
        Up to {MAX_DISPUTE_EVIDENCE} screenshots. JPEG, PNG or WebP, {MAX_EVIDENCE_FILE_MB}MB each.
      </p>
      {error && <p className="text-xs" style={{ color: '#C8102E' }}>{error}</p>}
    </div>
  );
}

function ReportProblemModal({ orderId, onClose, onSubmitted }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    if (busy) return;
    onClose();
  };

  const handleSubmit = async () => {
    if (!reason) {
      setError('Select what went wrong.');
      return;
    }
    if (details.trim().length < 20) {
      setError('Please describe the issue in at least 20 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const urls = files.length > 0 ? await uploadDisputeEvidence(files) : [];
      await reportHandoverProblem(orderId, {
        reason,
        details: details.trim(),
        screenshots: urls,
      });
      toast.success('Problem reported. eHub support will review it.');
      if (onSubmitted) onSubmitted();
      onClose();
    } catch (err) {
      console.error('Report problem error:', err);
      const message = err?.response?.data?.error || err?.message || 'Failed to report the problem';
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-problem-title"
      onClick={close}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#FEE2E2', color: '#C8102E' }}>
              <AlertTriangle size={18} />
            </span>
            <div>
              <h3 id="report-problem-title" className="font-heading text-lg font-bold text-konami-text">
                Report a problem
              </h3>
              <p className="text-xs text-konami-text-muted">
                Payment stays in escrow while eHub support reviews your evidence.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="Close report form"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-konami-text-muted hover:text-konami-text disabled:opacity-60"
          >
            <X size={18} />
          </button>
        </div>

        <div>
          <label htmlFor="report-reason" className="block text-xs font-semibold text-konami-text-muted mb-1.5">
            What went wrong?
          </label>
          <select
            id="report-reason"
            value={reason}
            onChange={(e) => { setReason(e.target.value); setError(''); }}
            className="w-full bg-konami-light-gray border border-konami-mid-gray rounded-xl px-3 py-2.5 text-sm text-konami-text outline-none focus:border-konami-blue transition-colors"
          >
            <option value="">Select a reason</option>
            {DISPUTE_REASON_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="report-details" className="block text-xs font-semibold text-konami-text-muted mb-1.5">
            What happened?
          </label>
          <textarea
            id="report-details"
            value={details}
            onChange={(e) => { setDetails(e.target.value); setError(''); }}
            rows={4}
            maxLength={2000}
            placeholder="Explain what you expected, what happened instead, and anything else eHub support should know."
            className="w-full bg-konami-light-gray border border-konami-mid-gray rounded-xl px-3 py-2.5 text-sm text-konami-text outline-none focus:border-konami-blue transition-colors resize-none"
          />
          <p className="text-xs text-konami-text-muted mt-1">
            {details.trim().length < 20
              ? `${20 - details.trim().length} more character${20 - details.trim().length === 1 ? '' : 's'} needed`
              : 'Ready to submit'}
          </p>
        </div>

        <div>
          <p className="block text-xs font-semibold text-konami-text-muted mb-1.5">
            Screenshots (optional)
          </p>
          <ScreenshotPicker files={files} onChange={setFiles} disabled={busy} />
        </div>

        {error && <p className="text-xs" style={{ color: '#C8102E' }}>{error}</p>}

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="flex-1 py-3 rounded-xl text-sm font-semibold border border-konami-mid-gray text-konami-text-dim hover:bg-konami-light-gray transition-colors disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={busy}
            className="flex-1 py-3 rounded-xl text-sm font-heading font-bold uppercase tracking-wide bg-[#FFF100] text-gray-900 hover:bg-yellow-300 transition-colors disabled:opacity-60"
          >
            {busy ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </div>
    </div>
  );
}

function DisputeDetails({ order }) {
  return (
    <div className="p-4 rounded-xl space-y-3" style={{ background: '#FEF2F2', border: '1px solid #FECACA' }}>
      <div className="flex items-start gap-2">
        <AlertTriangle size={16} className="shrink-0 mt-0.5" style={{ color: '#B91C1C' }} />
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#B91C1C' }}>
            Problem reported
          </p>
          <p className="text-sm font-semibold" style={{ color: '#7F1D1D' }}>
            {disputeReasonLabel(order.disputeReason)}
          </p>
          {order.disputeDetails && (
            <p className="text-xs mt-1" style={{ color: '#374151' }}>{order.disputeDetails}</p>
          )}
          {(order.disputedAt || order.disputeRaisedAt) && (
            <p className="text-[11px] mt-1" style={{ color: '#6B7280' }}>
              {formatDateTime(order.disputedAt || order.disputeRaisedAt)}
            </p>
          )}
        </div>
      </div>
      <EvidenceThumbs urls={order.disputeEvidence} />
      <p className="text-xs" style={{ color: '#B91C1C' }}>
        Payment is frozen in escrow while eHub support reviews the case.
      </p>
    </div>
  );
}

function DisputeReplies({ replies }) {
  const list = Array.isArray(replies) ? replies.filter((reply) => reply && reply.message) : [];
  if (list.length === 0) return null;
  return (
    <div className="space-y-3">
      <p className="text-xs font-bold uppercase tracking-wide text-konami-text-muted">
        Seller replies
      </p>
      {list.map((reply, index) => (
        <div key={reply.id || `${index}`} className="rounded-xl border border-konami-mid-gray bg-white p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-konami-text">{reply.name || 'Seller'}</p>
            {reply.at && <p className="text-[11px] text-konami-text-muted">{formatDateTime(reply.at)}</p>}
          </div>
          <p className="text-sm text-konami-text-dim whitespace-pre-wrap break-words">{reply.message}</p>
          <EvidenceThumbs urls={reply.evidence} />
        </div>
      ))}
    </div>
  );
}

function SellerDisputeReplyForm({ orderId, onSent }) {
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async () => {
    if (!message.trim()) {
      setError('Write a reply for eHub support before sending.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const urls = files.length > 0 ? await uploadDisputeEvidence(files) : [];
      await replyToOrderDispute(orderId, { message: message.trim(), screenshots: urls });
      toast.success('Reply sent to eHub support.');
      setMessage('');
      setFiles([]);
      if (onSent) onSent();
    } catch (err) {
      console.error('Dispute reply error:', err);
      const detail = err?.response?.data?.error || err?.message || 'Failed to send the reply';
      setError(detail);
      toast.error(detail);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="dispute-reply" className="block text-xs font-semibold text-konami-text-muted mb-1.5">
          Reply to the report
        </label>
        <textarea
          id="dispute-reply"
          value={message}
          onChange={(e) => { setMessage(e.target.value); setError(''); }}
          rows={4}
          maxLength={2000}
          placeholder="Explain your side and add any details eHub support should check."
          className="w-full bg-konami-light-gray border border-konami-mid-gray rounded-xl px-3 py-2.5 text-sm text-konami-text outline-none focus:border-konami-blue transition-colors resize-none"
        />
        <p className="text-xs text-konami-text-muted mt-1">{message.length}/2000</p>
      </div>

      <ScreenshotPicker files={files} onChange={setFiles} disabled={busy} />

      {error && <p className="text-xs" style={{ color: '#C8102E' }}>{error}</p>}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={busy}
        className="btn-primary w-full text-sm py-3 flex items-center justify-center gap-2"
      >
        {busy ? <><Loader size={16} className="animate-spin" /> Sending...</> : <><Send size={16} /> Send Reply</>}
      </button>
    </div>
  );
}

export default function OrderDetailPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const paymentSuccess = searchParams.get('payment') === 'success';
  const { currentUser } = useAuth();
  const { order, loading, error } = useOrder(id);
  const [deliveries, setDeliveries] = useState([]);
  const [actionLoading, setActionLoading] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showReportProblem, setShowReportProblem] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const autoVerifiedRef = useRef(false);

  useEffect(() => {
    if (!id) return;
    const unsub = subscribeToDeliveries(id, setDeliveries, () => {});
    return unsub;
  }, [id]);

  // Self-heal: the payment provider confirms M-Pesa payments via webhook, and
  // the order snapshot updates in real time once it fires. If the webhook is
  // late, poll the order-status endpoint for a short while so the buyer sees the
  // payment confirmed instead of staring at pending_payment.
  useEffect(() => {
    if (!paymentSuccess || autoVerifiedRef.current) return;
    if (!order || order.status !== 'pending_payment') return;
    if (order.paymentStatus === 'paid' || isPaidStatus(order.status)) return;
    autoVerifiedRef.current = true;
    let cancelled = false;
    let retryTimer = null;
    let attempts = 0;

    const poll = async () => {
      attempts += 1;
      try {
        const data = await verifyOrderPayment(id);
        if (cancelled) return;
        if (data?.status && data.status !== 'pending_payment') {
          toast.success('Payment confirmed. The seller has been notified.');
          return;
        }
      } catch (err) {
        console.error('Auto payment verification failed:', err);
      }
      if (!cancelled && attempts < 10) {
        retryTimer = setTimeout(poll, 3000);
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [paymentSuccess, order, id]);

  if (loading) {
    return (
      <div className="w-full max-w-screen overflow-x-hidden pt-16 pb-20 md:pb-0 min-h-screen bg-konami-light-gray">
        <div className="max-w-6xl mx-auto px-4 py-8 animate-pulse">
          <div className="flex flex-col lg:flex-row gap-6">
            <div className="lg:w-[400px] space-y-4">
              <div className="h-56 bg-white/10 rounded-2xl border border-konami-mid-gray" />
              <div className="h-40 bg-white/10 rounded-2xl border border-konami-mid-gray" />
            </div>
            <div className="flex-1 h-80 bg-white/10 rounded-2xl border border-konami-mid-gray" />
          </div>
        </div>
      </div>
    );
  }
  if (error) return <DeniedScreen />;
  if (!order) return <NotFoundScreen />;
  if (!canViewOrder(order, currentUser)) return <DeniedScreen />;

  const status = canonicalStatus(order.status);
  const isPaid = order.paymentStatus === 'paid' || isPaidStatus(order.status);
  const isClosed = ['completed', 'disputed', 'refunded', 'cancelled', 'expired'].includes(status);
  const isConfirming = paymentSuccess && !isPaid && status === 'pending_payment';
  const paymentStatusConfig = isConfirming ? PAYMENT_STATUS.confirming : PAYMENT_STATUS[order.paymentStatus];
  const statusConfig = ORDER_STATUS[status] || {};
  const isBuyer = Boolean(currentUser && order.buyerId === currentUser.uid);
  const isSeller = Boolean(currentUser && order.sellerId === currentUser.uid);

  const handoverDone = hasHandoverDone(order);
  const loginShared = hasReachedStage(order, 'seller_shared_login');
  const disputeOpen = ['open', 'under_review'].includes(order.disputeStatus);
  const disputeWindowExpired = isDisputeWindowExpired(order);

  const canConfirmReceipt = isBuyer && buyerCanConfirm(order.status) && handoverDone;
  const canReportProblem =
    isBuyer &&
    buyerCanReportProblem(order.status) &&
    !disputeOpen &&
    !disputeWindowExpired;
  const canShareLogin = isSeller && sellerCanShareLogin(order.status) && !handoverDone;
  const canMarkDone =
    isSeller &&
    sellerCanMarkHandoverDone(order.status) &&
    loginShared &&
    !handoverDone;
  const canBuyerLogIn =
    isBuyer &&
    buyerCanMarkLoggedIn(order.status) &&
    loginShared &&
    !handoverDone &&
    !hasReachedStage(order, 'buyer_logged_in');
  const canBuyerChangeCredentials =
    isBuyer &&
    buyerCanChangeCredentials(order.status) &&
    loginShared &&
    !handoverDone &&
    !hasReachedStage(order, 'buyer_changed_credentials');
  const canReview = isBuyer && status === 'completed';
  const showWindow = isPaid && handoverDone && status === 'credentials_submitted';
  const linkType = order.listingAccountLinkType || order.accountLinkType || '';

  const handleConfirmAllGood = async () => {
    setActionLoading(true);
    try {
      await confirmHandover(id);
      setShowConfirm(false);
      setShowReviewForm(true);
      toast.success('Handover confirmed. Payment released to the seller.');
    } catch (err) {
      console.error('Handover confirm error:', err);
      toast.error(err?.response?.data?.error || 'Could not confirm the handover right now.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleShareLogin = async () => {
    setActionLoading(true);
    try {
      await shareLoginDetails(id);
      toast.success('Login shared. The buyer has been notified.');
    } catch (err) {
      console.error('Share login error:', err);
      toast.error(err?.response?.data?.error || 'Could not mark the login as shared.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBuyerLoggedIn = async () => {
    setActionLoading(true);
    try {
      await markBuyerLoggedIn(id);
      toast.success('Marked as logged in.');
    } catch (err) {
      console.error('Buyer logged in error:', err);
      toast.error(err?.response?.data?.error || 'Could not update this step.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBuyerChangedCredentials = async () => {
    setActionLoading(true);
    try {
      await markBuyerChangedCredentials(id);
      toast.success('Marked as changed. Tell the seller so they can tap Handover done.');
    } catch (err) {
      console.error('Buyer changed credentials error:', err);
      toast.error(err?.response?.data?.error || 'Could not update this step.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleHandoverDone = async () => {
    setActionLoading(true);
    try {
      await markHandoverDone(id);
      toast.success('Handover done. The buyer has 30 minutes to check the account.');
    } catch (err) {
      console.error('Handover done error:', err);
      toast.error(err?.response?.data?.error || 'Could not mark the handover done.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyPayment = async () => {
    setVerifyingPayment(true);
    try {
      await verifyOrderPayment(id);
      toast.success('Payment status checked. This page updates automatically.');
    } catch (err) {
      console.error('Payment verify error:', err);
      toast.error(err?.response?.data?.error || 'Could not verify the payment right now. Try again in a moment.');
    } finally {
      setVerifyingPayment(false);
    }
  };

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-16 pb-20 md:pb-0 min-h-screen bg-konami-light-gray animate-fade-in">
      <div className="max-w-6xl mx-auto px-4 py-6 md:py-8">
        {isConfirming && (
          <div className="bg-blue-600 text-white rounded-xl p-4 mb-6 flex items-center gap-3">
            <Loader size={20} className="shrink-0 animate-spin" />
            <div className="flex-1">
              <p className="font-heading font-bold text-sm uppercase">Confirming your payment</p>
              <p className="text-white/80 text-xs">
                Your M-Pesa payment was approved. We're confirming it now — this page updates automatically once confirmed.
              </p>
            </div>
            <button
              onClick={handleVerifyPayment}
              disabled={verifyingPayment}
              className="shrink-0 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide bg-white/20 hover:bg-white/30 rounded-lg px-3 py-2 transition-colors disabled:opacity-60"
            >
              {verifyingPayment ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {verifyingPayment ? 'Checking…' : 'Check Now'}
            </button>
          </div>
        )}

        {paymentSuccess && isPaid && !isClosed && !isConfirming && (
          <div className="bg-green-500 text-white rounded-xl p-4 mb-6 flex items-center gap-3">
            <CheckCircle size={20} className="shrink-0" />
            <div>
              <p className="font-heading font-bold text-sm uppercase">You're almost done.</p>
              <p className="text-white/80 text-xs">
                Your payment is confirmed. The seller has been notified and will share the login details with you.
              </p>
            </div>
          </div>
        )}

        {isSeller && order.sellerOverdueFlaggedAt && status === 'awaiting_seller_delivery' && (
          <div
            className="mb-6 flex items-start gap-3 rounded-xl p-4"
            style={{ background: '#FEE2E2', border: '1px solid #FECACA' }}
            role="alert"
          >
            <AlertTriangle size={20} className="shrink-0 mt-0.5" style={{ color: '#B91C1C' }} />
            <div>
              <p className="font-heading text-sm font-bold uppercase" style={{ color: '#B91C1C' }}>
                {order.sellerSuspended ? 'Account suspended — login not shared' : 'Account flagged — login not shared'}
              </p>
              <p className="text-xs mt-1" style={{ color: '#7F1D1D' }}>
                This order is overdue. Your account has been flagged. Share the login details now and tap "I have shared the login details".
              </p>
              <p className="text-xs mt-1" style={{ color: '#7F1D1D' }}>
                {order.sellerWarningCount > 0 && (
                  <>Warning {order.sellerWarningCount} of 3. </>
                )}
                {order.sellerSuspended
                  ? 'Your seller account is suspended and cannot create new listings. Contact support to appeal.'
                  : 'At 3 warnings your seller account is suspended automatically.'}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-6">
          <div className="lg:w-[400px] shrink-0 space-y-4">
            <div className="card p-5 space-y-4">
              <div>
                <p className="text-xs text-konami-text-muted mb-1">Order ID</p>
                <p className="text-sm font-mono text-konami-text break-all">{id}</p>
              </div>
              <div>
                <p className="text-xs text-konami-text-muted mb-1">Date</p>
                <p className="text-sm text-konami-text">{formatDate(order.createdAt)}</p>
              </div>
              {order.listingId && (
                <div>
                  <p className="text-xs text-konami-text-muted mb-1">Listing</p>
                  <Link to={`/listing/${order.listingId}`} className="text-sm text-konami-blue hover:underline">
                    {order.listingTitle || 'View Listing'}
                  </Link>
                </div>
              )}
              <div>
                <p className="text-xs text-konami-text-muted mb-1">Amount</p>
                <p className="font-heading text-xl font-bold text-konami-text">{formatKES(order.amount)}</p>
              </div>
              {linkType && (
                <div>
                  <p className="text-xs text-konami-text-muted mb-1">Account Link</p>
                  <p className="text-sm text-konami-text">{accountLinkTypeLabel(linkType)}</p>
                  {requiresUnlinkAcknowledgment(linkType) && (
                    <p className="text-[11px] text-konami-text-muted mt-1">
                      The seller must unlink this account before handover.
                    </p>
                  )}
                </div>
              )}
              {order.paymentReference && (
                <div>
                  <p className="text-xs text-konami-text-muted mb-1">Payment Reference</p>
                  <p className="text-sm text-konami-text font-mono">{order.paymentReference}</p>
                </div>
              )}
              {order.paymentChannel && (
                <div>
                  <p className="text-xs text-konami-text-muted mb-1">Payment Channel</p>
                  <p className="text-sm text-konami-text capitalize">{order.paymentChannel.replace('_', ' ')}</p>
                </div>
              )}
              {paymentStatusConfig && (
                <div>
                  <p className="text-xs text-konami-text-muted mb-1">Payment Status</p>
                  <p className={`text-sm font-semibold ${paymentStatusConfig.color}`}>{paymentStatusConfig.label}</p>
                </div>
              )}
              <div>
                <p className="text-xs text-konami-text-muted mb-2">Status</p>
                <span className={`text-sm font-semibold ${statusConfig.color || 'text-konami-text-dim'}`}>
                  {statusConfig.label || order.status}
                </span>
              </div>
            </div>

            {isPaid ? (
              <HandoverTracker order={order} />
            ) : (
              <div className="card p-5">
                <h3 className="font-heading text-sm font-bold text-konami-text mb-3">Order Progress</h3>
                <p className="text-sm text-konami-text-muted">
                  Waiting for payment. Handover stages appear here once your payment is confirmed.
                </p>
              </div>
            )}

            <div className="card p-5">
              <p className="text-xs text-konami-text-muted mb-2">Seller</p>
              <p className="text-sm font-medium text-konami-text">{order.sellerDisplayName || 'Unknown'}</p>
              {order.sellerId && (
                <p className="text-xs text-konami-text-muted mt-1">ID: {order.sellerId.slice(0, 12)}...</p>
              )}
            </div>

            <div className="space-y-3">
              <AdminWhatsAppButton orderId={order?.id} listingTitle={order?.listingTitle} />

              <DirectContactSection order={order} isBuyer={isBuyer} isSeller={isSeller} />

              {isBuyer ? (
                <OrderStatePanel guide={isConfirming ? {
                  tone: 'waiting',
                  title: 'CONFIRMING PAYMENT',
                  whatHappened: 'M-Pesa accepted your payment. We are confirming it now — this can take a few seconds.',
                  next: 'This page updates automatically once confirmed. No need to pay again.',
                  whoActs: 'eHub × ZetuPay',
                  ctaLabel: 'Check payment status',
                } : buyerGuide(order)}>
                  <HandoverGuide role="buyer" />

                  {isBuyer && deliveries.length > 0 && isPaid && status !== 'pending_payment' && (
                    <details className="group">
                      <summary className="text-sm font-bold text-konami-blue cursor-pointer flex items-center gap-1.5 select-none">
                        <KeyRound size={15} className="shrink-0" /> View login details shared by the seller
                      </summary>
                      <div className="mt-3">
                        <CredentialsList deliveries={deliveries} />
                      </div>
                    </details>
                  )}

                  {status === 'disputed' && (order.disputeReason || order.disputeDetails) && (
                    <>
                      <DisputeDetails order={order} />
                      <DisputeReplies replies={order.disputeReplies} />
                    </>
                  )}

                  {status === 'pending_payment' && !isConfirming && order.listingId && (
                    <Link to={`/listing/${order.listingId}`} className="btn-primary w-full text-sm py-3 flex items-center justify-center gap-2">
                      <ShoppingBag size={16} /> Continue to Pay
                    </Link>
                  )}

                  {showWindow && (
                    <VerificationCountdown
                      order={order}
                      paused={showConfirm || showReportProblem}
                      audience="buyer"
                    />
                  )}

                  {showConfirm ? (
                    <div className="bg-white rounded-xl p-4 space-y-3 border border-konami-mid-gray">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="text-konami-red shrink-0 mt-0.5" />
                        <p className="text-sm text-konami-text-dim">
                          Confirm only when you can log in and the account is under your control. This releases the payment to the seller and cannot be undone.
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <button
                          onClick={handleConfirmAllGood}
                          disabled={actionLoading}
                          className="btn-primary flex-1 text-sm py-2.5"
                        >
                          {actionLoading ? 'Processing...' : 'Yes, Confirm — Release Payment'}
                        </button>
                        <button
                          onClick={() => setShowConfirm(false)}
                          disabled={actionLoading}
                          className="flex-1 text-sm py-2.5 rounded-xl font-heading font-bold uppercase tracking-wide border border-konami-mid-gray text-konami-text hover:bg-konami-light-gray transition-all duration-200 active:scale-[0.97] disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {(canBuyerLogIn || canBuyerChangeCredentials) && (
                        <div className="flex flex-col sm:flex-row gap-3">
                          {canBuyerLogIn && (
                            <button
                              onClick={handleBuyerLoggedIn}
                              disabled={actionLoading}
                              className="flex-1 text-sm py-3 rounded-xl font-heading font-bold uppercase tracking-wide border-2 border-konami-blue text-konami-blue hover:bg-konami-blue/10 transition-colors disabled:opacity-60"
                            >
                              I can log in
                            </button>
                          )}
                          {canBuyerChangeCredentials && (
                            <button
                              onClick={handleBuyerChangedCredentials}
                              disabled={actionLoading}
                              className="flex-1 text-sm py-3 rounded-xl font-heading font-bold uppercase tracking-wide border-2 border-konami-blue text-konami-blue hover:bg-konami-blue/10 transition-colors disabled:opacity-60"
                            >
                              I changed the email and password
                            </button>
                          )}
                        </div>
                      )}

                      {canConfirmReceipt && (
                        <button
                          onClick={() => setShowConfirm(true)}
                          className="btn-primary w-full text-sm py-3 flex items-center justify-center gap-2"
                        >
                          <Shield size={16} />
                          Confirm, all good
                        </button>
                      )}

                      {canReportProblem && (
                        <button
                          onClick={() => setShowReportProblem(true)}
                          className="w-full border-2 border-red-400 text-red-400 font-heading font-bold uppercase rounded-xl px-6 py-3 hover:bg-red-400/10 transition-colors flex items-center justify-center gap-2"
                        >
                          <AlertTriangle size={16} />
                          Report a problem
                        </button>
                      )}

                      {disputeWindowExpired && !canReportProblem && status === 'credentials_submitted' && (
                        <div className="w-full border-2 border-gray-400 text-gray-500 font-heading font-bold uppercase rounded-xl px-6 py-3 flex items-center justify-center gap-2" style={{ background: '#F9FAFB' }}>
                          <AlertTriangle size={16} className="text-gray-500" />
                          Check window closed — contact admin
                        </div>
                      )}

                      {status === 'awaiting_seller_delivery' && canReportProblem && (
                        <p className="text-xs text-konami-text-muted">
                          Waiting for the seller to share the login details? You can report a problem at any time while payment is held.
                        </p>
                      )}
                    </>
                  )}

                  {canReview && !showReviewForm && (
                    <button
                      onClick={() => setShowReviewForm(true)}
                      className="w-full inline-flex items-center justify-center gap-2 bg-[#FFF100] text-gray-900 font-heading font-bold uppercase tracking-wide rounded-xl px-6 py-3 hover:bg-yellow-300 transition-colors"
                    >
                      <Star size={18} className="fill-gray-900" />
                      Leave a Review
                    </button>
                  )}

                  {order.disputeResolution && (status === 'completed' || status === 'refunded') && (
                    <div className="bg-white rounded-xl p-4 space-y-2 border" style={{ borderColor: status === 'refunded' ? '#C8102E' : '#16A34A' }}>
                      <div className="flex items-center gap-2">
                        <CheckCircle size={16} className={`${status === 'refunded' ? 'text-konami-red' : 'text-green-600'} shrink-0`} />
                        <p className={`text-sm font-bold uppercase ${status === 'refunded' ? '' : 'text-green-600'}`} style={status === 'refunded' ? { color: '#C8102E' } : {}}>
                          Dispute Resolved — {status === 'refunded' ? 'Refunded to You' : 'Released to Seller'}
                        </p>
                      </div>
                      <p className="text-xs text-konami-text-dim">
                        {status === 'refunded'
                          ? `The dispute was resolved in your favour. ${order.disputeResolvedAt || order.resolvedAt ? 'Resolved on ' + formatDate(order.disputeResolvedAt || order.resolvedAt) + '. ' : ''}Your refund is being processed back to your payment method.`
                          : `The dispute was resolved in the seller's favour${order.disputeResolvedAt || order.resolvedAt ? ' on ' + formatDate(order.disputeResolvedAt || order.resolvedAt) : ''}. The order is complete.`}
                      </p>
                      <p className="text-xs text-konami-text-dim">
                        Check your notifications and the chat below for the resolution details.
                      </p>
                    </div>
                  )}
                </OrderStatePanel>
              ) : (
                <OrderStatePanel guide={sellerGuide(order)}>
                  <HandoverGuide role="seller" />

                  {canShareLogin && !loginShared && (
                    <button
                      onClick={handleShareLogin}
                      disabled={actionLoading}
                      className="btn-primary w-full text-sm py-3 flex items-center justify-center gap-2"
                    >
                      <CheckCircle size={16} />
                      I have shared the login details
                    </button>
                  )}

                  {canMarkDone && (
                    <button
                      onClick={handleHandoverDone}
                      disabled={actionLoading}
                      className="w-full text-sm py-3 rounded-xl font-heading font-bold uppercase tracking-wide bg-[#FFF100] text-gray-900 hover:bg-yellow-300 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                    >
                      <Check size={16} />
                      Handover done
                    </button>
                  )}

                  {canShareLogin && (
                    <details className="group rounded-xl border border-konami-mid-gray bg-white p-4">
                      <summary className="cursor-pointer text-xs font-semibold text-konami-blue select-none">
                        Share the login here instead of WhatsApp
                      </summary>
                      <div className="mt-3">
                        <SellerDeliveryForm order={order} />
                      </div>
                    </details>
                  )}

                  {showWindow && (
                    <VerificationCountdown order={order} audience="seller" />
                  )}

                  {status === 'disputed' && (
                    <>
                      {(order.disputeReason || order.disputeDetails) && <DisputeDetails order={order} />}
                      <ContextHint tone="amber">
                        Reply below with your side and any screenshots. eHub support reviews the evidence before any payout.
                      </ContextHint>
                      <SellerDisputeReplyForm orderId={id} />
                      <DisputeReplies replies={order.disputeReplies} />
                    </>
                  )}

                  {status === 'completed' && (
                    <ContextHint>
                      No further action from you — the admin sends your payout to your registered payout phone number.
                    </ContextHint>
                  )}
                </OrderStatePanel>
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <ChatWindow orderId={id} order={order} currentUserId={currentUser?.uid} />
            <div className="mt-4">
              <OrderSupportMessages orderId={id} orderShortId={order.shortId || ''} />
            </div>
          </div>
        </div>
      </div>

      {showReportProblem && (
        <ReportProblemModal
          orderId={id}
          onClose={() => setShowReportProblem(false)}
        />
      )}

      {showReviewForm && canReview && (
        <ReviewForm
          orderId={id}
          sellerId={order.sellerId}
          sellerDisplayName={order.sellerDisplayName || 'this seller'}
          currentUser={currentUser}
          onClose={() => setShowReviewForm(false)}
          onSuccess={() => setShowReviewForm(false)}
        />
      )}
    </div>
  );
}
