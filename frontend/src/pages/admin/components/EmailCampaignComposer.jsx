import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Mail,
  Paperclip,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  cancelCampaign,
  getCampaignAudience,
  getCampaignDetail,
  getCampaigns,
  queueCampaign,
  sendCampaignTest,
} from '../../../services/emailCampaignsService';
import {
  AUDIENCE_OPTIONS,
  MAX_CAMPAIGN_ATTACHMENTS,
  TOKEN_OPTIONS,
  audienceLabel,
  buildCampaignPreview,
  containsEmoji,
  formatBytes,
  sampleRecipient,
  validateAttachmentMeta,
  validateCampaignInput,
} from '../../../utils/emailCampaignPreview';

// Bulk email composer shared by the Marketplace Admin Control Centre and the
// Super Admin Command Center. Palette matches the Control Centre: white text
// and #003BFF / #FFF100 accents on #001450 panels.
const T = {
  navy: '#001450',
  card: '#041B5C',
  cardSoft: '#062069',
  border: 'rgba(255,255,255,0.12)',
  borderSoft: 'rgba(255,255,255,0.08)',
  blue: '#003BFF',
  yellow: '#FFF100',
  text: '#FFFFFF',
  secondary: 'rgba(255,255,255,0.72)',
  muted: 'rgba(255,255,255,0.5)',
  red: '#F87171',
  green: '#34D399',
  orange: '#FB923C',
};

const STATUS_STYLES = {
  queued: { bg: 'rgba(0,59,255,0.2)', border: 'rgba(96,165,250,0.45)', color: '#93C5FD', label: 'Queued' },
  sending: { bg: 'rgba(255,241,0,0.14)', border: 'rgba(255,241,0,0.4)', color: T.yellow, label: 'Sending' },
  paused: { bg: 'rgba(249,115,22,0.16)', border: 'rgba(249,115,22,0.4)', color: T.orange, label: 'Paused' },
  completed: { bg: 'rgba(52,211,153,0.14)', border: 'rgba(52,211,153,0.4)', color: T.green, label: 'Completed' },
  failed: { bg: 'rgba(248,113,113,0.16)', border: 'rgba(248,113,113,0.4)', color: T.red, label: 'Failed' },
  cancelled: { bg: 'rgba(255,255,255,0.08)', border: 'rgba(255,255,255,0.2)', color: T.secondary, label: 'Cancelled' },
};

function statusStyle(status) {
  return STATUS_STYLES[status] || STATUS_STYLES.queued;
}

function formatWhen(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const index = result.indexOf(',');
      resolve(index >= 0 ? result.slice(index + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function FieldError({ children }) {
  if (!children) return null;
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-semibold" style={{ color: T.red }} role="alert">
      <AlertTriangle size={12} className="shrink-0 mt-0.5" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

export default function EmailCampaignComposer() {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('all');
  const [audienceData, setAudienceData] = useState({ recipients: [], total: 0, eligible: 0, optedOut: 0 });
  const [audienceLoading, setAudienceLoading] = useState(true);
  const [audienceError, setAudienceError] = useState('');
  const [selectedUids, setSelectedUids] = useState([]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [validationError, setValidationError] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const [queueBusy, setQueueBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [campaigns, setCampaigns] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancellingId, setCancellingId] = useState('');

  const subjectRef = useRef(null);
  const bodyRef = useRef(null);
  const lastFieldRef = useRef('body');
  const fileInputRef = useRef(null);

  const loadAudience = useCallback(async (nextAudience, { silent = false } = {}) => {
    if (!silent) setAudienceLoading(true);
    setAudienceError('');
    try {
      const query = nextAudience === 'custom' ? 'all' : nextAudience;
      const payload = await getCampaignAudience(query);
      setAudienceData({
        recipients: Array.isArray(payload.recipients) ? payload.recipients : [],
        total: Number(payload.total) || 0,
        eligible: Number(payload.eligible) || 0,
        optedOut: Number(payload.optedOut) || 0,
      });
    } catch (err) {
      setAudienceError(err?.message || 'Could not load the audience.');
    } finally {
      setAudienceLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setHistoryLoading(true);
    setHistoryError('');
    try {
      const payload = await getCampaigns({ limit: 50 });
      setCampaigns(Array.isArray(payload.campaigns) ? payload.campaigns : []);
    } catch (err) {
      setHistoryError(err?.message || 'Could not load campaign history.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial audience + history load
    loadAudience('all');
    loadHistory();
  }, [loadAudience, loadHistory]);

  const handleAudienceChange = (next) => {
    if (next === audience) return;
    setAudience(next);
    setConfirming(false);
    setValidationError('');
    // Custom selection is picked from all users, so reload the "all" list.
    loadAudience(next);
  };

  const validation = useMemo(
    () => validateCampaignInput({ subject, body, attachments }),
    [subject, body, attachments]
  );

  const eligibleRecipients = useMemo(
    () => (audienceData.recipients || []).filter((person) => !person.optedOut && person.email),
    [audienceData.recipients]
  );

  const selectedRecipients = useMemo(() => {
    if (audience !== 'custom') return [];
    const set = new Set(selectedUids);
    return eligibleRecipients.filter((person) => set.has(person.uid));
  }, [audience, eligibleRecipients, selectedUids]);

  const recipientCount =
    audience === 'custom' ? selectedRecipients.length : Number(audienceData.eligible) || 0;

  const previewRecipient = useMemo(
    () => sampleRecipient(audienceData.recipients || [], audience === 'custom' ? selectedUids : []),
    [audienceData.recipients, audience, selectedUids]
  );

  const preview = useMemo(
    () => buildCampaignPreview({ subject, body, recipient: previewRecipient }),
    [subject, body, previewRecipient]
  );

  const visibleRecipients = useMemo(() => {
    const term = recipientSearch.trim().toLowerCase();
    const list = audienceData.recipients || [];
    if (!term) return list;
    return list.filter((person) =>
      [person.name, person.username, person.email].join(' ').toLowerCase().includes(term)
    );
  }, [audienceData.recipients, recipientSearch]);

  const toggleRecipient = (uid) => {
    setSelectedUids((current) =>
      current.includes(uid) ? current.filter((id) => id !== uid) : [...current, uid]
    );
    setConfirming(false);
  };

  const selectAllEligible = () => {
    setSelectedUids(eligibleRecipients.map((person) => person.uid));
    setConfirming(false);
  };

  const insertToken = (token) => {
    const field = lastFieldRef.current === 'subject' ? 'subject' : 'body';
    const element = field === 'subject' ? subjectRef.current : bodyRef.current;
    const value = field === 'subject' ? subject : body;
    const start = element && typeof element.selectionStart === 'number' ? element.selectionStart : value.length;
    const end = element && typeof element.selectionEnd === 'number' ? element.selectionEnd : value.length;
    const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
    if (field === 'subject') setSubject(next);
    else setBody(next);
    setConfirming(false);
    if (element) {
      requestAnimationFrame(() => {
        element.focus();
        const caret = start + token.length;
        try {
          element.setSelectionRange(caret, caret);
        } catch {
          // Some input types do not expose selection ranges; caret at end is fine.
        }
      });
    }
  };

  const handleFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;
    setAttachmentError('');
    setAttachmentBusy(true);
    try {
      const next = [...attachments];
      for (const file of files) {
        if (next.length >= MAX_CAMPAIGN_ATTACHMENTS) {
          setAttachmentError(`You can attach at most ${MAX_CAMPAIGN_ATTACHMENTS} files.`);
          break;
        }
        const check = validateAttachmentMeta({
          filename: file.name,
          contentType: file.type,
          size: file.size,
        });
        if (!check.ok) {
          setAttachmentError(check.error);
          continue;
        }
        const contentBase64 = await readFileBase64(file);
        next.push({
          filename: file.name,
          contentType: file.type,
          size: file.size,
          contentBase64,
        });
      }
      setAttachments(next);
      setConfirming(false);
    } catch (err) {
      setAttachmentError(err?.message || 'Could not read that file.');
    } finally {
      setAttachmentBusy(false);
    }
  };

  const removeAttachment = (index) => {
    setAttachments((current) => current.filter((_, i) => i !== index));
    setAttachmentError('');
    setConfirming(false);
  };

  const payloadAttachments = () =>
    attachments.map(({ filename, contentType, size, contentBase64 }) => ({
      filename,
      contentType,
      size,
      contentBase64,
    }));

  const ensureReady = () => {
    if (!validation.ok) {
      setValidationError(validation.error || 'Please fix the campaign content.');
      return false;
    }
    setValidationError('');
    return true;
  };

  const handleTest = async () => {
    if (!ensureReady()) return;
    setTestBusy(true);
    try {
      const result = await sendCampaignTest({
        to: testTo.trim() || undefined,
        subject: subject.trim(),
        body: body.replace(/\r\n/g, '\n').trim(),
        attachments: payloadAttachments(),
      });
      toast.success(`Test email sent to ${result.to}`);
    } catch (err) {
      toast.error(err?.message || 'Could not send the test email.');
    } finally {
      setTestBusy(false);
    }
  };

  const handleQueueClick = () => {
    if (!ensureReady()) return;
    if (recipientCount === 0) {
      setValidationError(
        audience === 'custom'
          ? 'Select at least one eligible recipient.'
          : 'No eligible recipients in this audience.'
      );
      return;
    }
    setConfirming(true);
  };

  const handleQueue = async () => {
    setQueueBusy(true);
    try {
      const payload = await queueCampaign({
        subject: subject.trim(),
        body: body.replace(/\r\n/g, '\n').trim(),
        audience: audience === 'custom' ? 'all' : audience,
        selected:
          audience === 'custom'
            ? selectedRecipients.map((person) => ({ uid: person.uid, email: person.email }))
            : undefined,
        attachments: payloadAttachments(),
      });
      toast.success(
        `Campaign queued for ${payload?.campaign?.recipientCount ?? recipientCount} recipients`
      );
      setConfirming(false);
      setSubject('');
      setBody('');
      setAttachments([]);
      setAttachmentError('');
      setValidationError('');
      setSelectedUids([]);
      setTestTo('');
      loadHistory({ silent: true });
      loadAudience(audience, { silent: true });
    } catch (err) {
      toast.error(err?.message || 'Could not queue the campaign.');
    } finally {
      setQueueBusy(false);
    }
  };

  const openDetail = async (campaignId) => {
    setDetailLoading(true);
    setDetail({ id: campaignId });
    try {
      const payload = await getCampaignDetail(campaignId);
      setDetail(payload.campaign || null);
    } catch (err) {
      toast.error(err?.message || 'Could not load campaign details.');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCancel = async (campaign) => {
    if (!campaign?.id) return;
    setCancellingId(campaign.id);
    try {
      await cancelCampaign(campaign.id);
      toast.success('Campaign cancelled');
      loadHistory({ silent: true });
      if (detail?.id === campaign.id) openDetail(campaign.id);
    } catch (err) {
      toast.error(err?.message || 'Could not cancel the campaign.');
    } finally {
      setCancellingId('');
    }
  };

  const subjectError = subject.trim().length > 0 ? containsEmoji(subject) : false;
  const bodyError = body.trim().length > 0 ? containsEmoji(body) : false;
  const liveCheck = subject || body ? validation : { ok: false, error: '' };

  return (
    <div className="space-y-4 min-w-0">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-lg font-bold" style={{ color: T.text }}>
          <Mail size={18} color={T.yellow} />
          Bulk Email
        </h2>
        <p className="text-xs mt-1" style={{ color: T.secondary }}>
          Compose one branded eHub Market email, preview it with real merge tokens, send a test to
          yourself, then queue it for the selected audience. No emojis are allowed.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)] gap-4 min-w-0">
        {/* Composer */}
        <section
          className="min-w-0 rounded-xl p-4"
          style={{ background: T.card, border: `1px solid ${T.border}` }}
        >
          {/* Audience */}
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>
              1. Audience
            </p>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[...AUDIENCE_OPTIONS, { id: 'custom', label: 'Custom selection', hint: 'Pick specific people' }].map(
                (option) => {
                  const active = audience === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleAudienceChange(option.id)}
                      title={option.hint}
                      className="min-w-0 rounded-lg px-2.5 py-2 text-xs font-semibold text-left leading-snug transition-colors break-words"
                      style={
                        active
                          ? { background: T.blue, border: `1px solid ${T.blue}`, color: '#FFFFFF' }
                          : { background: T.cardSoft, border: `1px solid ${T.border}`, color: T.secondary }
                      }
                      aria-pressed={active}
                    >
                      {option.label}
                    </button>
                  );
                }
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: T.secondary }}>
              {audienceLoading ? (
                <span>Loading recipients...</span>
              ) : audienceError ? (
                <span style={{ color: T.red }}>{audienceError}</span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1">
                    <Users size={12} />
                    {audience === 'custom'
                      ? `${selectedRecipients.length} selected of ${eligibleRecipients.length} eligible`
                      : `${audienceData.eligible} eligible recipient${audienceData.eligible === 1 ? '' : 's'}`}
                  </span>
                  {audienceData.optedOut > 0 && (
                    <span>Excluded: {audienceData.optedOut} opted out</span>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => loadAudience(audience)}
                disabled={audienceLoading}
                className="inline-flex items-center gap-1 font-semibold disabled:opacity-50"
                style={{ color: '#93C5FD' }}
              >
                <RefreshCw size={11} className={audienceLoading ? 'animate-spin' : ''} />
                Refresh
              </button>
            </div>

            {audience === 'custom' && (
              <div
                className="mt-3 rounded-lg p-3 min-w-0"
                style={{ background: T.cardSoft, border: `1px solid ${T.borderSoft}` }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={recipientSearch}
                    onChange={(event) => setRecipientSearch(event.target.value)}
                    placeholder="Search name, username or email"
                    className="flex-1 min-w-0 rounded-lg px-3 py-2 text-xs outline-none"
                    style={{ background: T.navy, border: `1px solid ${T.border}`, color: T.text }}
                  />
                  <button
                    type="button"
                    onClick={selectAllEligible}
                    className="rounded-lg px-2.5 py-2 text-[11px] font-semibold"
                    style={{ background: 'rgba(0,59,255,0.24)', color: '#BFD2FF', border: '1px solid rgba(0,59,255,0.5)' }}
                  >
                    Select all eligible
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUids([])}
                    className="rounded-lg px-2.5 py-2 text-[11px] font-semibold"
                    style={{ background: 'rgba(255,255,255,0.06)', color: T.secondary, border: `1px solid ${T.border}` }}
                  >
                    Clear
                  </button>
                </div>
                <div className="mt-2 max-h-52 overflow-y-auto rounded-lg" style={{ border: `1px solid ${T.borderSoft}` }}>
                  {visibleRecipients.length === 0 ? (
                    <p className="px-3 py-4 text-xs" style={{ color: T.muted }}>
                      No matching users.
                    </p>
                  ) : (
                    visibleRecipients.map((person) => {
                      const disabled = person.optedOut || !person.email;
                      const checked = selectedUids.includes(person.uid);
                      return (
                        <label
                          key={person.uid}
                          className="flex items-start gap-2.5 px-3 py-2 cursor-pointer"
                          style={{
                            borderBottom: `1px solid ${T.borderSoft}`,
                            opacity: disabled ? 0.5 : 1,
                            cursor: disabled ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked && !disabled}
                            disabled={disabled}
                            onChange={() => toggleRecipient(person.uid)}
                            className="mt-0.5"
                            style={{ accentColor: T.blue }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold break-words" style={{ color: T.text }}>
                              {person.name || person.username || person.email || 'Unnamed user'}
                            </span>
                            <span className="block text-[11px] break-all" style={{ color: T.muted }}>
                              {person.email || 'No email'}
                              {person.optedOut ? ' - opted out' : ''}
                              {person.username ? ` - @${person.username}` : ''}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Message */}
          <div className="mt-4 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>
              2. Message
            </p>
            <label htmlFor="campaign-subject" className="block text-xs font-semibold mt-2 mb-1" style={{ color: T.secondary }}>
              Subject <span style={{ color: T.muted }}>({subject.trim().length}/150)</span>
            </label>
            <input
              id="campaign-subject"
              ref={subjectRef}
              type="text"
              value={subject}
              maxLength={150}
              onFocus={() => { lastFieldRef.current = 'subject'; }}
              onChange={(event) => { setSubject(event.target.value); setConfirming(false); setValidationError(''); }}
              placeholder="Friday Drop is live on eHub Market"
              className="w-full min-w-0 rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{ background: T.navy, border: `1px solid ${subjectError ? T.red : T.border}`, color: T.text }}
            />
            {subjectError && <FieldError>Emojis are not allowed in campaign emails.</FieldError>}

            <label htmlFor="campaign-body" className="block text-xs font-semibold mt-3 mb-1" style={{ color: T.secondary }}>
              Message <span style={{ color: T.muted }}>({body.length}/8000)</span>
            </label>
            <textarea
              id="campaign-body"
              ref={bodyRef}
              value={body}
              maxLength={8000}
              rows={9}
              onFocus={() => { lastFieldRef.current = 'body'; }}
              onChange={(event) => { setBody(event.target.value); setConfirming(false); setValidationError(''); }}
              placeholder={'Hi {{firstName}},\n\nFresh eFootball accounts are live on eHub Market...'}
              className="w-full min-w-0 rounded-lg px-3 py-2.5 text-sm outline-none resize-y"
              style={{ background: T.navy, border: `1px solid ${bodyError ? T.red : T.border}`, color: T.text }}
            />
            {bodyError && <FieldError>Emojis are not allowed in campaign emails.</FieldError>}

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] mr-1" style={{ color: T.muted }}>
                Insert token:
              </span>
              {TOKEN_OPTIONS.map((entry) => (
                <button
                  key={entry.token}
                  type="button"
                  onClick={() => insertToken(entry.token)}
                  title={`Insert ${entry.label} into the ${lastFieldRef.current}`}
                  className="rounded-md px-2 py-1 text-[11px] font-semibold"
                  style={{ background: 'rgba(255,241,0,0.1)', color: T.yellow, border: '1px solid rgba(255,241,0,0.3)' }}
                >
                  {entry.token}
                </button>
              ))}
            </div>
          </div>

          {/* Attachments */}
          <div className="mt-4 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>
              3. Attachments (optional)
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                id="campaign-attachments"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                multiple
                className="hidden"
                onChange={handleFiles}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={attachmentBusy || attachments.length >= MAX_CAMPAIGN_ATTACHMENTS}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50"
                style={{ background: T.cardSoft, border: `1px solid ${T.border}`, color: T.text }}
              >
                <Paperclip size={13} />
                {attachmentBusy ? 'Reading files...' : `Add files (${attachments.length}/${MAX_CAMPAIGN_ATTACHMENTS})`}
              </button>
              <span className="text-[11px]" style={{ color: T.muted }}>
                PDF, PNG or JPG. Up to {MAX_CAMPAIGN_ATTACHMENTS} files, 700 KB each.
              </span>
            </div>
            {attachmentError && <FieldError>{attachmentError}</FieldError>}
            {attachments.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {attachments.map((file, index) => (
                  <li
                    key={`${file.filename}-${index}`}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 min-w-0"
                    style={{ background: T.cardSoft, border: `1px solid ${T.borderSoft}` }}
                  >
                    <Paperclip size={13} className="shrink-0" style={{ color: T.yellow }} />
                    <span className="flex-1 min-w-0 text-xs break-all" style={{ color: T.text }}>
                      {file.filename}{' '}
                      <span style={{ color: T.muted }}>({formatBytes(file.size)})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAttachment(index)}
                      aria-label={`Remove ${file.filename}`}
                      className="p-1 rounded shrink-0"
                      style={{ color: T.red }}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {validationError && <FieldError>{validationError}</FieldError>}
          {!validation.ok && !validationError && liveCheck.error && (
            <p className="mt-3 text-[11px]" style={{ color: T.muted }}>
              {liveCheck.error}
            </p>
          )}

          {/* Test + queue */}
          <div className="mt-4 rounded-lg p-3 min-w-0" style={{ background: T.cardSoft, border: `1px solid ${T.borderSoft}` }}>
            <label htmlFor="campaign-test-to" className="block text-xs font-semibold mb-1" style={{ color: T.secondary }}>
              Send a test email
            </label>
            <div className="flex flex-col sm:flex-row gap-2 min-w-0">
              <input
                id="campaign-test-to"
                type="email"
                value={testTo}
                onChange={(event) => setTestTo(event.target.value)}
                placeholder="Leave blank to send to your admin email"
                className="flex-1 min-w-0 rounded-lg px-3 py-2 text-xs outline-none"
                style={{ background: T.navy, border: `1px solid ${T.border}`, color: T.text }}
              />
              <button
                type="button"
                onClick={handleTest}
                disabled={testBusy || !validation.ok}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50 shrink-0"
                style={{ background: 'rgba(255,255,255,0.08)', color: T.text, border: `1px solid ${T.border}` }}
              >
                <Send size={13} />
                {testBusy ? 'Sending test...' : 'Send test'}
              </button>
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: T.muted }}>
              Test emails arrive with a [TEST] prefix and are personalised with your admin account.
            </p>
          </div>

          {confirming ? (
            <div
              className="mt-4 rounded-lg p-3 min-w-0"
              style={{ background: 'rgba(0,59,255,0.16)', border: '1px solid rgba(96,165,250,0.45)' }}
              role="alertdialog"
              aria-label="Confirm campaign"
            >
              <p className="text-sm font-bold" style={{ color: T.text }}>
                Queue this campaign for {recipientCount} eligible recipient{recipientCount === 1 ? '' : 's'}?
              </p>
              <p className="text-xs mt-1 break-words" style={{ color: T.secondary }}>
                Audience: {audience === 'custom' ? 'Custom selection' : audienceLabel(audience)}. Sending starts in the
                background at the configured daily and per-second limits. Opted-out users are always excluded. You
                can cancel from the history list while it is still queued or sending.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleQueue}
                  disabled={queueBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-60"
                  style={{ background: T.blue, color: '#FFFFFF' }}
                >
                  <CheckCircle2 size={14} />
                  {queueBusy ? 'Queueing...' : 'Confirm and queue'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={queueBusy}
                  className="rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
                  style={{ background: 'rgba(255,255,255,0.08)', color: T.secondary, border: `1px solid ${T.border}` }}
                >
                  Keep editing
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleQueueClick}
              disabled={queueBusy || !validation.ok || recipientCount === 0 || audienceLoading}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold disabled:opacity-50"
              style={{ background: T.yellow, color: T.navy }}
            >
              <Send size={15} />
              Queue campaign
            </button>
          )}
        </section>

        {/* Preview */}
        <aside
          className="min-w-0 rounded-xl p-4 self-start"
          style={{ background: T.card, border: `1px solid ${T.border}` }}
        >
          <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>
            Live preview
          </p>
          <p className="text-[11px] mt-1 break-words" style={{ color: T.secondary }}>
            Sample recipient: {previewRecipient.name} ({previewRecipient.email})
          </p>
          <div className="mt-3 rounded-xl overflow-hidden min-w-0" style={{ background: '#FFFFFF', border: `1px solid ${T.border}` }}>
            <div className="px-4 py-3" style={{ background: T.navy }}>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: T.yellow }}>
                eHub Market
              </p>
            </div>
            <div className="px-4 py-4 min-w-0">
              <p className="text-[10px] break-words" style={{ color: '#6B7280' }}>
                From: eHub Market Support
              </p>
              <p className="text-sm font-bold mt-1 break-words" style={{ color: '#001450' }}>
                {preview.subject || '(subject will appear here)'}
              </p>
              <p
                className="text-xs mt-3 whitespace-pre-wrap break-words leading-relaxed"
                style={{ color: '#374151' }}
              >
                {preview.body || '(your message will appear here)'}
              </p>
              <p className="text-[10px] mt-4 pt-3 break-words" style={{ color: '#6B7280', borderTop: '1px solid #E5E7EB' }}>
                {preview.footer} - Unsubscribe link is added to every email.
              </p>
            </div>
          </div>
          {attachments.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] font-semibold" style={{ color: T.secondary }}>
                Attached to each email:
              </p>
              <ul className="mt-1 space-y-1">
                {attachments.map((file, index) => (
                  <li key={`${file.filename}-preview-${index}`} className="flex items-center gap-1.5 text-[11px] break-all" style={{ color: T.muted }}>
                    <Paperclip size={11} className="shrink-0" />
                    {file.filename}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {/* History */}
      <section
        className="min-w-0 rounded-xl p-4"
        style={{ background: T.card, border: `1px solid ${T.border}` }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-bold" style={{ color: T.text }}>
              Campaign history
            </p>
            <p className="text-[11px]" style={{ color: T.muted }}>
              Queued campaigns send in the background. Open a campaign to see per-recipient status.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadHistory()}
            disabled={historyLoading}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{ background: T.cardSoft, border: `1px solid ${T.border}`, color: T.secondary }}
          >
            <RefreshCw size={12} className={historyLoading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {historyError ? (
          <p className="mt-3 text-xs" style={{ color: T.red }}>
            {historyError}
          </p>
        ) : historyLoading ? (
          <div className="mt-3 space-y-2">
            {[0, 1].map((row) => (
              <div key={row} className="rounded-lg animate-pulse" style={{ height: 70, background: T.cardSoft }} />
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <p className="mt-3 text-xs" style={{ color: T.muted }}>
            No campaigns yet. Your first queued campaign will appear here.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {campaigns.map((campaign) => {
              const badge = statusStyle(campaign.status);
              const total = Number(campaign.recipientCount) || 0;
              const sent = Number(campaign.sentCount) || 0;
              const failed = Number(campaign.failedCount) || 0;
              const progress = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
              const canCancel = ['queued', 'sending', 'paused'].includes(campaign.status);
              return (
                <li
                  key={campaign.id}
                  className="rounded-lg p-3 min-w-0"
                  style={{ background: T.cardSoft, border: `1px solid ${T.borderSoft}` }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold break-words" style={{ color: T.text }}>
                        {campaign.subject || '(no subject)'}
                      </p>
                      <p className="text-[11px] mt-0.5 break-words" style={{ color: T.muted }}>
                        {audienceLabel(campaign.audience)} - {formatWhen(campaign.createdAt)}
                        {campaign.createdByName || campaign.createdByEmail
                          ? ` - by ${campaign.createdByName || campaign.createdByEmail}`
                          : ''}
                      </p>
                    </div>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0"
                      style={{ background: badge.bg, border: `1px solid ${badge.border}`, color: badge.color }}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${progress}%`, background: failed > 0 ? T.orange : T.blue }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] break-words" style={{ color: T.secondary }}>
                      {sent} sent - {Number(campaign.failedCount) || 0} failed - {Number(campaign.pendingCount) || 0} pending
                      {' '}of {total}
                      {Number(campaign.skippedCount) > 0 ? ` - ${campaign.skippedCount} skipped` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openDetail(campaign.id)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                        style={{ background: 'rgba(0,59,255,0.2)', border: '1px solid rgba(96,165,250,0.4)', color: '#BFD2FF' }}
                      >
                        <Eye size={12} />
                        View
                      </button>
                      {canCancel && (
                        <button
                          type="button"
                          onClick={() => handleCancel(campaign)}
                          disabled={cancellingId === campaign.id}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                          style={{ background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.35)', color: T.red }}
                        >
                          <Trash2 size={12} />
                          {cancellingId === campaign.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      )}
                    </div>
                  </div>
                  {campaign.lastError && (
                    <p className="mt-2 text-[11px] break-words" style={{ color: T.red }}>
                      Last error: {campaign.lastError}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Detail modal */}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,6,26,0.7)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Campaign details"
          onClick={(event) => { if (event.target === event.currentTarget) setDetail(null); }}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl p-4 min-w-0"
            style={{ background: T.navy, border: `1px solid ${T.border}` }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: T.muted }}>
                  Campaign details
                </p>
                <p className="text-sm font-bold mt-1 break-words" style={{ color: T.text }}>
                  {detailLoading ? 'Loading...' : detail.subject || '(no subject)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                aria-label="Close campaign details"
                className="p-1.5 rounded-lg shrink-0"
                style={{ background: 'rgba(255,255,255,0.08)', color: T.secondary }}
              >
                <X size={16} />
              </button>
            </div>

            {detailLoading ? (
              <div className="mt-4 space-y-2">
                <div className="rounded-lg animate-pulse" style={{ height: 56, background: T.card }} />
                <div className="rounded-lg animate-pulse" style={{ height: 120, background: T.card }} />
              </div>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: T.secondary }}>
                  <span
                    className="rounded-full px-2 py-0.5 font-bold"
                    style={{
                      background: statusStyle(detail.status).bg,
                      border: `1px solid ${statusStyle(detail.status).border}`,
                      color: statusStyle(detail.status).color,
                    }}
                  >
                    {statusStyle(detail.status).label}
                  </span>
                  <span>{audienceLabel(detail.audience)}</span>
                  <span>{formatWhen(detail.createdAt)}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    ['Recipients', detail.recipientCount],
                    ['Sent', detail.sentCount],
                    ['Failed', detail.failedCount],
                    ['Pending', detail.pendingCount],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="rounded-lg px-2.5 py-2 min-w-0"
                      style={{ background: T.card, border: `1px solid ${T.borderSoft}` }}
                    >
                      <p className="text-[10px] uppercase tracking-wide" style={{ color: T.muted }}>{label}</p>
                      <p className="text-sm font-bold" style={{ color: T.text }}>{Number(value) || 0}</p>
                    </div>
                  ))}
                </div>
                {detail.lastError && (
                  <p className="mt-3 text-xs break-words" style={{ color: T.red }}>
                    Last error: {detail.lastError}
                  </p>
                )}
                <div className="mt-3 rounded-lg p-3 min-w-0" style={{ background: T.card, border: `1px solid ${T.borderSoft}` }}>
                  <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: T.muted }}>Message</p>
                  <p className="mt-1 text-xs whitespace-pre-wrap break-words leading-relaxed" style={{ color: T.text }}>
                    {detail.body}
                  </p>
                </div>
                {Array.isArray(detail.attachments) && detail.attachments.length > 0 && (
                  <div className="mt-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: T.muted }}>Attachments</p>
                    <ul className="mt-1 space-y-1">
                      {detail.attachments.map((file, index) => (
                        <li key={`${file.filename}-${index}`} className="flex items-center gap-1.5 text-xs break-all" style={{ color: T.secondary }}>
                          <Paperclip size={12} className="shrink-0" />
                          {file.filename} {file.size ? `(${formatBytes(file.size)})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: T.muted }}>
                    Recipients (sample)
                  </p>
                  {Array.isArray(detail.recipientSample) && detail.recipientSample.length > 0 ? (
                    <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg" style={{ border: `1px solid ${T.borderSoft}` }}>
                      {detail.recipientSample.map((recipient) => (
                        <li
                          key={`${recipient.id}-${recipient.email}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 min-w-0"
                          style={{ borderBottom: `1px solid ${T.borderSoft}` }}
                        >
                          <span className="min-w-0 text-xs break-all" style={{ color: T.text }}>
                            {recipient.email}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: T.muted }}>
                            {recipient.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs" style={{ color: T.muted }}>No recipient rows recorded.</p>
                  )}
                </div>
                {['queued', 'sending', 'paused'].includes(detail.status) && (
                  <button
                    type="button"
                    onClick={() => handleCancel(detail)}
                    disabled={cancellingId === detail.id}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50"
                    style={{ background: 'rgba(248,113,113,0.14)', border: '1px solid rgba(248,113,113,0.4)', color: T.red }}
                  >
                    <Trash2 size={13} />
                    {cancellingId === detail.id ? 'Cancelling...' : 'Cancel campaign'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
