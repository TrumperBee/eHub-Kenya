import { useCallback, useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/admin/AdminLayout';
import PayoutsTab from './tabs/PayoutsTab';
import UsersTab from './tabs/UsersTab';
import AdminApplicationsPage from './AdminApplicationsPage';
import AdminListingsPage from './AdminListingsPage';
import AdminOrdersPage from './AdminOrdersPage';
import AdminDisputesPage from './AdminDisputesPage';
import AdminFridayDropsPage from './AdminFridayDropsPage';
import DeveloperSettingsTab from './tabs/DeveloperSettingsTab';
import AnalyticsTab from './tabs/AnalyticsTab';
import MarketplaceAdminsTab from './tabs/MarketplaceAdminsTab';
import AuditLogTab from './tabs/AuditLogTab';
import EmailCampaignComposer from './components/EmailCampaignComposer';
import SoldAccountsTab from './components/SoldAccountsTab';
import NeedsAttentionList from './components/NeedsAttentionList';
import { BACKEND_URL } from '../../utils/constants';
import { formatKES } from '../../utils/formatters';
import { useAuth } from '../../context/AuthContext';
import useOpenDisputeCount from '../../hooks/useOpenDisputeCount';
import { uploadListingImages } from '../../services/paymentService';
import {
  getAdminOverview,
  getAdminPayouts,
  getAdminSoldAccounts,
  getAdminOrderDetail,
} from '../../services/adminDataService';
import {
  BarChart3,
  Banknote,
  Flame,
  Package,
  RefreshCw,
  Scale,
  Settings,
  ShoppingBag,
  ShoppingCart,
  UserCheck,
  Users,
  Wallet,
  Upload,
  Plus,
  X,
  UserCog,
  ScrollText,
  Mail,
} from 'lucide-react';

const TABS = [
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'payouts', label: 'Payouts', icon: Wallet },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'sellers', label: 'Sellers', icon: UserCheck },
  { id: 'listings', label: 'Listings', icon: Package },
  { id: 'orders', label: 'Orders', icon: ShoppingCart },
  { id: 'sold-accounts', label: 'Sold Accounts', icon: ShoppingBag },
  { id: 'disputes', label: 'Disputes', icon: Scale },
  { id: 'drops', label: 'Friday Drops', icon: Flame },
  { id: 'upload', label: 'Upload Account', icon: Upload },
  { id: 'marketplace-admins', label: 'Marketplace Admins', icon: UserCog },
  { id: 'audit-log', label: 'Audit Log', icon: ScrollText },
  { id: 'campaigns', label: 'Bulk Email', icon: Mail },
  { id: 'developer', label: 'Developer Settings', icon: Settings },
];

const TAB_IDS = new Set(TABS.map((tab) => tab.id));

const CARD_STYLES = {
  blue: { background: '#EFF6FF', color: '#1D4ED8', bar: '#003BFF' },
  gold: { background: '#FFFBEB', color: '#B45309', bar: '#D4AF37' },
  green: { background: '#ECFDF5', color: '#047857', bar: '#16A34A' },
};

function StatCard({ label, value, sub, icon, tone = 'blue' }) {
  const style = CARD_STYLES[tone] || CARD_STYLES.blue;
  return (
    <div
      className="bg-white border border-konami-mid-gray rounded-xl p-5"
      style={{ borderTopColor: style.bar, borderTopWidth: 3 }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-konami-text-muted">{label}</p>
          <p className="font-heading text-2xl font-bold text-konami-text mt-1 truncate">{value}</p>
          {sub && <p className="text-xs text-konami-text-muted mt-1">{sub}</p>}
        </div>
        <span
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ background: style.background, color: style.color }}
        >
          {icon}
        </span>
      </div>
    </div>
  );
}

// Upload Account Tab Component
function UploadAccountTab() {
  const { currentUser } = useAuth();
  const [sellers, setSellers] = useState([]);
  const [sellersLoading, setSellersLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(false);
  const [errors, setErrors] = useState({});
  const [playerInput, setPlayerInput] = useState('');
  const fileInputRef = useRef(null);

  const TIER_OPTIONS = ['bronze', 'silver', 'gold', 'legendary'];
  const PLATFORM_OPTIONS = ['android', 'ios', 'both'];
  const TIER_STRENGTH_DESC = {
    bronze: 'Squad Strength: 3100 - 3179',
    silver: 'Squad Strength: 3180 - 3199',
    gold: 'Squad Strength: 3200 - 3249',
    legendary: 'Squad Strength: 3250 and above',
  };
  const PLATFORM_LABELS = { android: 'Android', ios: 'iOS', both: 'Both' };

  // Load approved sellers
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const idToken = await currentUser.getIdToken();
        const { data } = await axios.get(`${BACKEND_URL}/api/admin/sellers/approved`, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (active && data.success) {
          setSellers(data.sellers || []);
        }
      } catch (err) {
        console.error('Failed to load sellers:', err);
      } finally {
        if (active) setSellersLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [currentUser]);

  const [form, setForm] = useState({
    sellerId: '',
    title: '',
    tier: '',
    platform: 'android',
    goldCoins: '',
    gp: '',
    featuredPlayers: [],
    photos: [],
    description: '',
    price: '',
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
    const title = form.title.trim();
    const description = form.description.trim();
    if (!form.sellerId) errs.sellerId = 'Select a seller';
    if (!title || title.length > 80) errs.title = 'Title is required (max 80 chars)';
    if (!form.tier) errs.tier = 'Select a tier';
    if (!form.platform) errs.platform = 'Select a platform';
    if (description.length < 30) errs.description = 'Description must be at least 30 characters';
    if (description.length > 1000) errs.description = 'Description max 1000 characters';
    const price = Number(form.price);
    if (!price || price < 100) errs.price = 'Price must be at least KES 100';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) { toast.error('Please fix the errors'); return; }
    setSubmitting(true);

    let photoUrls = [];
    if (form.photos.length > 0) {
      setUploadProgress(true);
      try {
        // Upload photos to Cloudinary via frontend (same as seller listing)
        const result = await uploadListingImages(form.photos);
        photoUrls = result.urls || [];
      } catch (err) {
        console.error('Upload error:', err);
        toast.error(err?.message || 'Image upload failed. Try again.');
        setSubmitting(false);
        setUploadProgress(false);
        return;
      }
      setUploadProgress(false);
    }

    try {
      const idToken = await currentUser.getIdToken();
      const { data } = await axios.post(
        `${BACKEND_URL}/api/admin/create-listing-as-seller`,
        {
          sellerId: form.sellerId,
          title: form.title.trim(),
          description: form.description.trim(),
          tier: form.tier,
          platform: form.platform,
          price: Number(form.price),
          goldCoins: Number(form.goldCoins) || 0,
          gp: Number(form.gp) || 0,
          featuredPlayers: form.featuredPlayers,
          photoUrls,
        },
        { headers: { Authorization: `Bearer ${idToken}` } }
      );

      if (data.success) {
        toast.success('Listing created successfully!');
        setForm({
          sellerId: '',
          title: '',
          tier: '',
          platform: 'android',
          goldCoins: '',
          gp: '',
          featuredPlayers: [],
          photos: [],
          description: '',
          price: '',
        });
        setPlayerInput('');
      } else {
        toast.error(data.error || 'Failed to create listing');
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to create listing');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedTierColor = (t) => form.tier === t ? '#003BFF' : '#E0E0E0';
  const selectedPlatformColor = (p) => form.platform === p ? '#003BFF' : '#E0E0E0';

  return (
    <div className="w-full max-w-3xl mx-auto space-y-6">
      <div>
        <h3 className="font-heading text-lg font-bold text-konami-text">Upload Account as Seller</h3>
        <p className="text-xs text-konami-text-muted mt-1">
          Create a listing that appears as if the selected seller posted it. No admin marker is shown to buyers.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Assigned Seller */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6">
          <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-2" style={{ color: '#111111' }}>
            Assigned Seller <span className="text-red-500">*</span>
          </label>
          {sellersLoading ? (
            <div className="flex items-center gap-2 text-sm text-konami-text-muted">
              <div className="w-4 h-4 border-2 border-transparent rounded-full animate-spin" style={{ borderTopColor: '#003BFF' }} />
              Loading sellers...
            </div>
          ) : (
            <select
              value={form.sellerId}
              onChange={update('sellerId')}
              className="input-field max-w-md"
            >
              <option value="">Select a seller</option>
              {sellers.map((seller) => (
                <option key={seller.uid} value={seller.uid}>
                  {seller.displayName || seller.username || 'Unknown'} (@{seller.username || 'no-username'})
                  {seller.completedSalesCount > 0 && ` — ${seller.completedSalesCount} sales`}
                </option>
              ))}
            </select>
          )}
          {errors.sellerId && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.sellerId}</p>}
        </div>

        {/* Account Identity */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6 space-y-6">
          <div style={{ height: 4, background: '#FFF100' }} />
          <h3 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Account Identity</h3>

          <div>
            <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>
              Title <span className="text-xs font-normal lowercase" style={{ color: '#6B7280' }}>({form.title.length}/80)</span>
            </label>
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
                  <div className="font-heading text-xl font-bold uppercase" style={{ color: form.tier === t ? '#003BFF' : '#111111' }}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </div>
                  <p className="text-[11px] mt-1" style={{color:'#6B7280'}}>{TIER_STRENGTH_DESC[t]}</p>
                </button>
              ))}
            </div>
            {errors.tier && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.tier}</p>}
          </div>

          <div>
            <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-2" style={{ color: '#111111' }}>Platform</label>
            <div className="flex gap-2">
              {PLATFORM_OPTIONS.map((p) => (
                <button key={p} type="button" onClick={() => setForm(f => ({ ...f, platform: p }))}
                  className="flex-1 p-3 rounded-xl border-2 text-center transition-all min-h-[48px]"
                  style={{
                    borderColor: selectedPlatformColor(p),
                    background: form.platform === p ? 'rgba(0,59,255,0.05)' : '#FFFFFF',
                    boxShadow: form.platform === p ? '0 0 0 1px #003BFF' : 'none',
                  }}
                >
                  <p className="text-sm font-heading font-bold uppercase" style={{ color: form.platform === p ? '#003BFF' : '#111111' }}>
                    {PLATFORM_LABELS[p]}
                  </p>
                </button>
              ))}
            </div>
            {errors.platform && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.platform}</p>}
          </div>
        </div>

        {/* Account Stats */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6 space-y-6">
          <h3 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Account Stats</h3>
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

        {/* Featured Players */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6 space-y-4">
          <h3 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>
            Featured Players <span className="text-xs font-normal lowercase" style={{ color: '#6B7280' }}>({form.featuredPlayers.length}/20)</span>
          </h3>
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

        {/* Photos */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6 space-y-4">
          <h3 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>
            Photos <span className="text-xs font-normal lowercase" style={{ color: '#6B7280' }}>({form.photos.length}/5)</span>
          </h3>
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

        {/* Description */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6 space-y-4">
          <h3 className="font-heading text-base font-bold uppercase" style={{ color: '#003BFF' }}>Description</h3>
          <div>
            <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>DESCRIPTION</label>
            <textarea value={form.description} onChange={update('description')} className="input-field min-h-[120px] resize-y" rows={4} maxLength={1000} placeholder="e.g. This is a high-rated squad with multiple Legendary players. I have been using this account for 2 seasons.

Guarantee: This account's email has never been changed before. I guarantee delivery within 3 hours of payment." />
            {errors.description && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.description}</p>}
            <p className="text-xs mt-1" style={{ color: '#6B7280' }}>
              Describe the account. You may also include a guarantee statement (e.g. 'Email never previously changed', 'Delivered within 2 hours'). A guarantee builds buyer trust and increases sales.
            </p>
          </div>
        </div>

        {/* Pricing */}
        <div className="bg-white border border-konami-mid-gray rounded-xl p-6">
          <h3 className="font-heading text-base font-bold uppercase mb-4" style={{ color: '#003BFF' }}>Pricing</h3>
          <div>
            <label className="block text-sm font-heading font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>Price (KES)</label>
            <input type="number" value={form.price} onChange={update('price')} className="input-field max-w-xs" min="100" placeholder="e.g. 5000" />
            {errors.price && <p className="text-xs mt-1" style={{ color: '#C8102E' }}>{errors.price}</p>}
          </div>
          <p className="text-xs mt-3 p-3 rounded-xl" style={{ background: '#E8EDFF', color: '#374151', border: '1px solid #C7D2FE' }}>
            Popular accounts sell fast. List at a fair price and set a <strong>guarantee</strong> above to build buyer trust.
          </p>
        </div>

        {/* Submit */}
        <button type="submit" disabled={submitting || sellersLoading} className="btn-primary w-full flex items-center justify-center gap-2 text-lg py-5 disabled:opacity-60">
          {submitting ? (
            <><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Publishing...</>
          ) : 'Create Listing'}
        </button>
      </form>
    </div>
  );
}

export default function AdminDashboardPage() {
  const { currentUser } = useAuth();
  const { count: openDisputes } = useOpenDisputeCount();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const tab = TAB_IDS.has(tabParam) ? tabParam : 'payouts';

  const setTab = (id) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', id);
    setSearchParams(next, { replace: true });
  };

  const [overview, setOverview] = useState(null);
  const [payoutsData, setPayoutsData] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState('');
  const [reconciling, setReconciling] = useState(false);

  // Cards and the Payouts tab both come from the shared backend admin data
  // service — the same source the Marketplace Admin Control Centre reads — so
  // Orders / Payouts / Overview figures and status labels cannot diverge.
  const loadDashboard = useCallback(async () => {
    setOverviewLoading(true);
    setPayoutsLoading(true);
    setDashboardError('');
    try {
      const [overviewData, payouts] = await Promise.all([
        getAdminOverview(),
        getAdminPayouts(),
      ]);
      setOverview(overviewData);
      setPayoutsData(payouts);
    } catch (err) {
      console.error('Dashboard data load error:', err);
      setDashboardError(
        err?.response?.data?.error || 'Could not load dashboard data from the server.'
      );
    } finally {
      setOverviewLoading(false);
      setPayoutsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial dashboard fetch
    loadDashboard();
  }, [loadDashboard]);

  const refreshDashboard = () => {
    loadDashboard();
  };

  const handleReconcileStats = async () => {
    if (!currentUser) return;
    setReconciling(true);
    try {
      const idToken = await currentUser.getIdToken();
      await axios.post(
        `${BACKEND_URL}/api/stats/reconcile`,
        {},
        { headers: { Authorization: `Bearer ${idToken}` } }
      );
      toast.success('Homepage statistics recalculated from live data.');
      await loadDashboard();
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to recalculate stats');
    } finally {
      setReconciling(false);
    }
  };

  const kpis = overview?.kpis || {};
  const platformHealth = overview?.platformHealth || {};
  const cardsLoading = overviewLoading && !overview;

  const cards = [
    {
      label: 'Total Sales',
      value: cardsLoading ? '...' : `${kpis.completedOrdersCount ?? 0}`,
      sub: `${formatKES(kpis.totalRevenue || 0)} processed`,
      icon: <Banknote size={18} />,
      tone: 'blue',
    },
    {
      label: 'Pending Payouts',
      value: cardsLoading ? '...' : `${kpis.pendingPayoutsCount ?? 0}`,
      sub: `${formatKES(kpis.pendingPayoutsValue || 0)} to send sellers`,
      icon: <Wallet size={18} />,
      tone: 'gold',
    },
    {
      label: 'Active Listings',
      value: cardsLoading ? '...' : `${platformHealth.activeListings ?? 0}`,
      sub: 'Live on the marketplace',
      icon: <Package size={18} />,
      tone: 'green',
    },
    {
      label: 'Registered Users',
      value: cardsLoading ? '...' : `${platformHealth.totalUsers ?? 0}`,
      sub: 'Buyers, sellers and admins',
      icon: <Users size={18} />,
      tone: 'purple',
    },
  ];

  const badgeFor = (id) => {
    if (id === 'payouts') return kpis.pendingPayoutsCount || 0;
    if (id === 'disputes') return openDisputes || 0;
    return 0;
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-bold text-konami-text">Command Center</h2>
            <p className="text-xs text-konami-text-muted mt-1">
              Live marketplace numbers and the actions that need your attention.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={refreshDashboard}
              disabled={overviewLoading}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-konami-mid-gray text-konami-text-dim hover:text-konami-text transition-colors disabled:opacity-60"
            >
              <RefreshCw size={14} className={overviewLoading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button
              onClick={handleReconcileStats}
              disabled={reconciling}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors disabled:opacity-60"
              style={{ borderColor: '#003BFF', color: '#003BFF' }}
            >
              <RefreshCw size={14} className={reconciling ? 'animate-spin' : ''} />
              {reconciling ? 'Recalculating...' : 'Recalculate Homepage Stats'}
            </button>
          </div>
        </div>

        {dashboardError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <span>{dashboardError}</span>
            <button
              type="button"
              onClick={refreshDashboard}
              className="text-xs font-bold uppercase tracking-wide underline"
            >
              Try again
            </button>
          </div>
        )}

        <NeedsAttentionList
          items={Array.isArray(overview?.needsAttention) ? overview.needsAttention : []}
          theme="light"
          onOpen={() => setTab('orders')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {cards.map((card) => (
            <StatCard key={card.label} {...card} />
          ))}
        </div>

        <div className="bg-white border border-konami-mid-gray rounded-xl p-1.5 overflow-x-auto">
          <nav className="flex items-center gap-1 min-w-max" aria-label="Admin sections">
            {TABS.map((item) => {
              const Icon = item.icon;
              const badge = badgeFor(item.id);
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-konami-blue text-white'
                      : 'text-konami-text-muted hover:text-konami-text hover:bg-konami-light-gray'
                  }`}
                >
                  <Icon size={15} />
                  {item.label}
                  {badge > 0 && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold ${
                        active ? 'bg-white/20 text-white' : 'bg-konami-red text-white'
                      }`}
                    >
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <section>
          {tab === 'analytics' && <AnalyticsTab />}
          {tab === 'payouts' && (
            <PayoutsTab
              data={payoutsData}
              loading={payoutsLoading}
              onRefresh={loadDashboard}
            />
          )}
          {tab === 'users' && <UsersTab />}
          {tab === 'sellers' && <AdminApplicationsPage embedded />}
          {tab === 'listings' && <AdminListingsPage embedded />}
          {tab === 'orders' && <AdminOrdersPage embedded />}
          {tab === 'sold-accounts' && (
            <SoldAccountsTab
              fetchAccounts={getAdminSoldAccounts}
              fetchOrderDetail={getAdminOrderDetail}
            />
          )}
          {tab === 'disputes' && <AdminDisputesPage embedded />}
          {tab === 'drops' && <AdminFridayDropsPage embedded />}
          {tab === 'upload' && <UploadAccountTab />}
          {tab === 'marketplace-admins' && <MarketplaceAdminsTab />}
          {tab === 'audit-log' && <AuditLogTab />}
          {tab === 'campaigns' && <EmailCampaignComposer />}
          {tab === 'developer' && <DeveloperSettingsTab />}
        </section>
      </div>
    </AdminLayout>
  );
}