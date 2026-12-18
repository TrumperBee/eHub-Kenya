import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, X, Plus, Flame, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { createListing, SUSPENDED_SELLER_MESSAGE } from '../../services/listingsService';
import { submitDrop } from '../../services/fridayDropsService';
import { validateDropPrice } from '../../services/fridayDropGuard';
import { uploadListingImages } from '../../services/paymentService';
import { PLATFORMS } from '../../utils/constants';
import { normalizeAccountLinkType, requiresUnlinkAcknowledgment } from '../../utils/handover';
import AccountLinkField from '../../components/listings/AccountLinkField';
import TierBadge from '../../components/listings/TierBadge';
import toast from 'react-hot-toast';

const TIER_OPTIONS = ['bronze', 'silver', 'gold', 'legendary'];
const PLATFORM_OPTIONS = Object.keys(PLATFORMS);
const TIER_STRENGTH_DESC = {
  bronze: 'Squad Strength: 3100 - 3179',
  silver: 'Squad Strength: 3180 - 3199',
  gold: 'Squad Strength: 3200 - 3249',
  legendary: 'Squad Strength: 3250 and above',
};

export default function CreateListingPage() {
  const navigate = useNavigate();
  const { userProfile } = useAuth();
  const fileInputRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(false);
  const [playerInput, setPlayerInput] = useState('');
  const [errors, setErrors] = useState({});

  // Suspended sellers keep access to their dashboard and existing orders, but
  // can never publish a new listing (rules + createListing enforce it too).
  const suspended = userProfile?.suspended === true;

  const [form, setForm] = useState({
    title: '',
    tier: '',
    platform: 'android',
    accountLinkType: '',
    unlinkAcknowledged: false,
    goldCoins: '',
    gp: '',
    featuredPlayers: [],
    photos: [],
    description: '',
    price: '',
    submitAsDrop: false,
    dropPrice: '',
  });

  const update = (field) => (e) => setForm(p => ({ ...p, [field]: e.target.value }));

  const handleAddPlayer = () => {
    const name = playerInput.trim();
    if (!name) return;
    if (form.featuredPlayers.length >= 20) { toast.error('Max 20 players'); return; }
    if (form.featuredPlayers.includes(name)) { toast.error('Player already added'); return; }
    setForm(p => ({ ...p, featuredPlayers: [...p.featuredPlayers, name] }));
    setPlayerInput('');
  };

  const handleRemovePlayer = (index) => {
    setForm(p => ({ ...p, featuredPlayers: p.featuredPlayers.filter((_, i) => i !== index) }));
  };

  const handlePlayerKeyDown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); handleAddPlayer(); }
  };

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    const remaining = 5 - form.photos.length;
    const toAdd = files.slice(0, remaining);
    setForm(p => ({ ...p, photos: [...p.photos, ...toAdd] }));
    if (e.target) e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    const remaining = 5 - form.photos.length;
    const toAdd = files.slice(0, remaining);
    setForm(p => ({ ...p, photos: [...p.photos, ...toAdd] }));
  };

  const removePhoto = (index) => {
    setForm(p => ({ ...p, photos: p.photos.filter((_, i) => i !== index) }));
  };

  const validate = () => {
    const errs = {};
    // SECURITY: trim before validating/saving so whitespace cannot pad a title
    // or description past the Firestore rules limits.
    const title = form.title.trim();
    const description = form.description.trim();
    if (!title || title.length > 80) errs.title = 'Title is required (max 80 chars)';
    if (!form.tier) errs.tier = 'Select a tier';
    const linkType = normalizeAccountLinkType(form.accountLinkType);
    if (!linkType) errs.accountLinkType = 'Select how the account is linked';
    if (requiresUnlinkAcknowledgment(linkType) && !form.unlinkAcknowledged) {
      errs.unlinkAcknowledged = 'Confirm that you will unlink this account before handover';
    }
    if (description.length < 30) errs.description = 'Description must be at least 30 characters';
    if (description.length > 1000) errs.description = 'Description max 1000 characters';
    const price = Number(form.price);
    if (!price || price < 100) errs.price = 'Price must be at least KES 100';

    if (form.submitAsDrop) {
      const dropError = validateDropPrice(price, form.dropPrice);
      if (dropError) errs.dropPrice = dropError;
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (suspended) { toast.error(SUSPENDED_SELLER_MESSAGE); return; }
    if (!validate()) { toast.error('Please fix the errors'); return; }
    setSubmitting(true);

    let photoUrls = [];
    if (form.photos.length > 0) {
      setUploadProgress(true);
      try {
        const result = await uploadListingImages(form.photos);
        photoUrls = result.urls;
      } catch (err) {
        console.error('Upload error:', err);
        toast.error(err.message || 'Image upload failed. Try again.');
        setSubmitting(false);
        setUploadProgress(false);
        return;
      }
      setUploadProgress(false);
    }

    try {
      const linkType = normalizeAccountLinkType(form.accountLinkType);
      const listingRef = await createListing({
        sellerId: userProfile.uid,
        sellerDisplayName: userProfile.sellerDisplayName || userProfile.displayName,
        sellerPhotoURL: userProfile.photoURL || null,
        sellerRating: userProfile.sellerRating || 0,
        title: form.title.trim(),
        description: form.description.trim(),
        tier: form.tier,
        platform: form.platform || 'android',
        accountLinkType: linkType,
        unlinkAcknowledged: requiresUnlinkAcknowledgment(linkType) ? form.unlinkAcknowledged === true : false,
        price: Number(form.price),
        photos: photoUrls,
        goldCoins: Number(form.goldCoins) || 0,
        gp: Number(form.gp) || 0,
        featuredPlayers: form.featuredPlayers,
      });

      if (form.submitAsDrop) {
        await submitDrop({
          listingId: listingRef.id,
          sellerId: userProfile.uid,
          sellerName: userProfile.sellerDisplayName || userProfile.displayName || 'Unknown Seller',
          sellerPhotoURL: userProfile.photoURL || null,
          sellerRating: userProfile.sellerRating || 0,
          title: form.title,
          photo: photoUrls[0] || null,
          tier: form.tier,
          platform: form.platform || 'android',
          regularPrice: Number(form.price),
          dropPrice: Number(form.dropPrice),
          featuredPlayers: form.featuredPlayers,
          goldCoins: Number(form.goldCoins) || 0,
          gp: Number(form.gp) || 0,
        });
        toast.success(form.dropPrice
          ? 'Listing published and Friday Drop submitted for review!'
          : 'Listing published successfully!');
      } else {
        toast.success('Listing published successfully!');
      }
      navigate('/transfer-room');
    } catch (err) {
      toast.error(err.message || 'Failed to create listing');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedTierColor = (t) => form.tier === t ? '#003BFF' : '#E0E0E0';

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen animate-fade-in" style={{ background: '#F5F5F5' }}>
      <div className="max-w-3xl mx-auto px-4 py-8">
        {suspended && (
          <div className="mb-6 flex items-start gap-3 rounded-xl p-4" style={{ background: '#FEE2E2', border: '1px solid #FECACA' }}>
            <AlertTriangle size={20} className="shrink-0 mt-0.5" style={{ color: '#B91C1C' }} />
            <div>
              <p className="font-heading text-sm font-bold uppercase" style={{ color: '#B91C1C' }}>
                Seller account suspended
              </p>
              <p className="text-xs mt-1" style={{ color: '#7F1D1D' }}>
                Your account was suspended for repeated failure to deliver paid orders, so new listings are blocked.
                Contact support to appeal.
              </p>
            </div>
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="card overflow-hidden">
            <div style={{ height: 4, background: '#FFF100' }} />
            <div className="p-6 space-y-6">
              <h2 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Account Identity</h2>

              <div>
                <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>Title <span className="text-xs font-normal lowercase" style={{ color: '#6B7280' }}>({form.title.length}/80)</span></label>
                <input type="text" value={form.title} onChange={update('title')} className="input-field" maxLength={80} placeholder="e.g. Endgame 104+ Legends Squad" />
                {errors.title && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.title}</p>}
              </div>

              <div>
                <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-2" style={{ color: '#111111' }}>Tier</label>
                <div className="flex gap-2">
                  {TIER_OPTIONS.map((t) => (
                    <button key={t} type="button" onClick={() => setForm(p => ({ ...p, tier: t }))}
                      className="flex-1 p-3 rounded-xl border-2 text-center transition-all min-h-[48px]"
                      style={{
                        borderColor: selectedTierColor(t),
                        background: form.tier === t ? 'rgba(0,59,255,0.05)' : '#FFFFFF',
                        boxShadow: form.tier === t ? '0 0 0 1px #003BFF' : 'none',
                      }}
                    >
                      <TierBadge tier={t} size="lg" />
                      <p className="text-[11px] mt-1" style={{color:'#6B7280'}}>{TIER_STRENGTH_DESC[t]}</p>
                    </button>
                  ))}
                </div>
                {errors.tier && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.tier}</p>}
                <p className="text-xs italic mt-2" style={{ color: '#6B7280' }}>
                  Select the tier that matches your squad's overall strength rating. You can find your squad strength in eFootball &gt; Squad &gt; Overall.
                </p>
              </div>

              <div>
                <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-2" style={{ color: '#111111' }}>Platform</label>
                <div className="flex gap-2">
                  {PLATFORM_OPTIONS.map((p) => (
                    <button key={p} type="button" onClick={() => setForm(f => ({ ...f, platform: p }))}
                      className="flex-1 p-3 rounded-xl border-2 text-center transition-all min-h-[48px]"
                      style={{
                        borderColor: form.platform === p ? '#003BFF' : '#E0E0E0',
                        background: form.platform === p ? 'rgba(0,59,255,0.05)' : '#FFFFFF',
                        boxShadow: form.platform === p ? '0 0 0 1px #003BFF' : 'none',
                      }}
                    >
                      <p className="text-sm font-heading font-bold uppercase" style={{ color: form.platform === p ? '#003BFF' : '#111111' }}>
                        {PLATFORMS[p].label}
                      </p>
                    </button>
                  ))}
                </div>
                <p className="text-xs italic mt-2" style={{ color: '#6B7280' }}>
                  Which platform is this account on? Apple sign-in accounts are iOS-only and cannot be played on Android.
                </p>
              </div>

              <AccountLinkField
                value={form.accountLinkType}
                onChange={(type) => setForm((p) => ({
                  ...p,
                  accountLinkType: type,
                  unlinkAcknowledged: requiresUnlinkAcknowledgment(type) ? p.unlinkAcknowledged : false,
                }))}
                unlinkAcknowledged={form.unlinkAcknowledged}
                onUnlinkChange={(checked) => setForm((p) => ({ ...p, unlinkAcknowledged: checked }))}
                error={errors.accountLinkType}
                checkboxError={errors.unlinkAcknowledged}
              />

            </div>
          </div>

          <div className="card p-6 space-y-6">
            <h2 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Account Stats</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { label: 'Gold Coins', key: 'goldCoins' },
                { label: 'GP / Game Points', key: 'gp' },
              ].map((field) => (
                <div key={field.key}>
                  <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>{field.label}</label>
                  <input type="number" value={form[field.key]} onChange={update(field.key)} className="input-field" min="0" />
                </div>
              ))}
            </div>
          </div>

          <div className="card p-6 space-y-4">
            <h2 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>
              Featured Players <span className="text-xs font-normal lowercase" style={{ color: '#6B7280' }}>({form.featuredPlayers.length}/20)</span>
            </h2>
            <div className="flex items-center gap-2">
              <input type="text" value={playerInput} onChange={(e) => setPlayerInput(e.target.value)} onKeyDown={handlePlayerKeyDown}
                className="input-field flex-1" placeholder="Type player name and press Enter (e.g. Messi 108)" />
              <button type="button" onClick={handleAddPlayer} className="btn-blue !py-3 min-h-[48px]"><Plus size={16} /></button>
            </div>
            <div className="flex flex-wrap gap-2 min-h-[32px]">
              {form.featuredPlayers.map((name, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium" style={{ background: '#F0F4FF', border: '1px solid #003BFF', color: '#003BFF' }}>
                  {name}
                  <button type="button" onClick={() => handleRemovePlayer(i)} className="min-h-[24px] min-w-[24px] flex items-center justify-center" style={{ color: '#C8102E' }}><X size={12} /></button>
                </span>
              ))}
            </div>
          </div>

          <div className="card p-6 space-y-4">
            <h2 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>
              Photos <span className="text-xs font-normal lowercase" style={{ color: '#6B7280' }}>({form.photos.length}/5)</span>
            </h2>
            <div
              onDrop={handleDrop}
              onDragOver={(e) => e.preventDefault()}
              className="border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer min-h-[120px] flex flex-col items-center justify-center"
              style={{ borderColor: '#003BFF' }}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={32} className="mx-auto mb-2" style={{ color: '#003BFF' }} />
              <p className="text-sm font-medium" style={{ color: '#003BFF' }}>Drag photos here</p>
              <p className="text-xs mt-1" style={{ color: '#6B7280' }}>JPEG, PNG, WebP. Max 5MB each</p>
              <input ref={fileInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={handleFileSelect} className="hidden" />
            </div>

            {form.photos.length > 0 && (
              <div className="grid grid-cols-5 gap-2">
                {form.photos.map((file, i) => (
                  <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-konami-light-gray">
                    <img src={URL.createObjectURL(file)} alt="" className="w-full h-full object-cover" />
                    <button type="button" onClick={() => removePhoto(i)} className="absolute top-1 right-1 rounded-full p-0.5 text-white min-h-[24px] min-w-[24px] flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }}>
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {uploadProgress && (
              <div className="flex items-center gap-2 text-sm" style={{ color: '#6B7280' }}>
                <div className="w-4 h-4 border-2 border-transparent rounded-full animate-spin" style={{ borderTopColor: '#003BFF' }} />
                Uploading images...
              </div>
            )}
          </div>

          <div className="card p-6 space-y-4">
            <h2 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Description</h2>
            <div>
              <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>DESCRIPTION</label>
              <textarea value={form.description} onChange={update('description')} className="input-field min-h-[120px] resize-y" rows={4} maxLength={1000} placeholder="e.g. This is a high-rated squad with multiple Legendary players. I have been using this account for 2 seasons.

Guarantee: This account's email has never been changed before. I guarantee delivery within 3 hours of payment." />
              {errors.description && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.description}</p>}
              <p className="text-xs mt-1" style={{ color: '#6B7280' }}>
                Describe your account. You may also include a guarantee statement (e.g. 'Email never previously changed', 'Delivered within 2 hours'). A guarantee builds buyer trust and increases sales.
              </p>
              <p className="text-xs italic mt-1" style={{ color: '#6B7280' }}>
                Including a guarantee is optional but highly recommended.
              </p>
            </div>
          </div>

          <div className="card p-6">
            <h2 className="font-heading text-base font-bold uppercase mb-4" style={{ color: '#003BFF' }}>Pricing</h2>
            <div>
              <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>Price (KES)</label>
              <input type="number" value={form.price} onChange={update('price')} className="input-field max-w-xs" min="100" placeholder="e.g. 5000" />
              {errors.price && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.price}</p>}
            </div>
            <p className="text-xs mt-3 p-3 rounded-xl" style={{ background: '#E8EDFF', color: '#374151', border: '1px solid #C7D2FE' }}>
              Popular accounts sell fast. List at a fair price and set a <strong>guarantee</strong> above to build buyer trust.
            </p>
          </div>

          <div className="card p-6">
            <div style={{ height: 4, background: '#FFF100' }} />
            <div className="pt-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <Flame size={20} style={{ color: '#C8102E', marginTop: 2 }} />
                  <div>
                    <h2 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Friday Drop</h2>
                    <p className="text-xs mt-1" style={{ color: '#6B7280' }}>
                      List this account as a discounted Friday Drop deal. Once approved by our team, it goes live across the marketplace on the next Friday (12:00 AM – 11:59 PM EAT).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setForm(p => ({ ...p, submitAsDrop: !p.submitAsDrop, dropPrice: p.submitAsDrop ? '' : p.dropPrice }))}
                  className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${form.submitAsDrop ? 'bg-[#003BFF]' : 'bg-gray-300'}`}
                  aria-pressed={form.submitAsDrop}
                >
                  <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.submitAsDrop ? 'translate-x-6' : 'translate-x-0.5'}`} />
                </button>
              </div>

              {form.submitAsDrop && (
                <div className="rounded-xl p-4" style={{ background: '#FFF9E6', border: '1px solid #FFF100' }}>
                  <div>
                    <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>Drop Price (KES)</label>
                    <input type="number" value={form.dropPrice} onChange={update('dropPrice')} className="input-field max-w-xs" min="0" placeholder="e.g. 4000" />
                    {errors.dropPrice && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.dropPrice}</p>}
                  </div>
                  <p className="text-xs mt-2" style={{ color: '#6B7280' }}>
                    Must be at least 5% below your regular price. Buyers will see the original price struck through next to your discounted drop price.
                  </p>
                </div>
              )}
            </div>
          </div>

          <button type="submit" disabled={submitting || suspended} className="btn-primary w-full flex items-center justify-center gap-2 text-lg py-5 disabled:opacity-60">
            {submitting ? (
              <><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Publishing...</>
            ) : 'Publish Listing'}
          </button>
        </form>
      </div>
    </div>
  );
}
