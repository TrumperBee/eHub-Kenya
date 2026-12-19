import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { collection, query, orderBy, getDocs, doc, getDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { getListingById, incrementViewCount } from '../../services/listingsService';
import { useAuth } from '../../context/AuthContext';
import { useFridayDrop } from '../../context/FridayDropContext';
import { PLATFORMS } from '../../utils/constants';
import { formatKES } from '../../utils/formatters';
import { formatFridayLabel } from '../../utils/fridayUtils';
import { normalizeSalesCount } from '../../utils/sellerTier';
import {
  accountLinkTypeLabel,
  normalizeAccountLinkType,
  requiresUnlinkAcknowledgment,
} from '../../utils/handover';
import { formatRelativeTime } from '../../utils/formatters';
import SellerTierBadge from '../../components/common/SellerTierBadge';
import TierBadge from '../../components/listings/TierBadge';
import PlayerBadge from '../../components/listings/PlayerBadge';
import ReviewCard from '../../components/reviews/ReviewCard';
import BuyNowButton from '../../components/checkout/BuyNowButton';
import SaveButton from '../../components/listings/SaveButton';
import SafeImage from '../../components/common/SafeImage';
import Avatar from '../../components/common/Avatar';
import Seo from '../../components/common/Seo';
import NoIndexMeta from '../../components/common/NoIndexMeta';
import CommentSection from '../../components/comments/CommentSection';
import { toggleSaveListing, subscribeSavedListingIds } from '../../services/savedListingsService';
import { ChevronDown, ChevronUp, Shield, Star, Circle, ChevronRight, Flame, ShoppingBag, Copy, Check } from 'lucide-react';
import toast from 'react-hot-toast';

const statRows = [
  { label: 'Division', key: 'division' },
  { label: 'Overall Rating', key: 'overallRating' },
  { label: 'Gold Coins', key: 'goldCoins' },
  { label: 'GP', key: 'gp' },
  { label: 'Featured Players', key: 'featuredPlayersCount', isCount: true },
];

export default function ListingDetailPage() {
  const { id } = useParams();
  const { currentUser } = useAuth();
  const { getDropForListing } = useFridayDrop();
  const [listing, setListing] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showSteps, setShowSteps] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(0);
  const [isSaved, setIsSaved] = useState(false);
  const [sellerCompletedSalesCount, setSellerCompletedSalesCount] = useState(0);
  const [sellerVerified, setSellerVerified] = useState(false);
  const [copied, setCopied] = useState(false);

  // Subscribe to saved listings
  useEffect(() => {
    if (!currentUser || !listing) return;
    const unsubscribe = subscribeSavedListingIds(currentUser.uid, (ids) => {
      setIsSaved(ids.includes(listing.id));
    });
    return unsubscribe;
  }, [currentUser, listing]);

  useEffect(() => {
    if (!id) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset before the one-time listing fetch
    setLoading(true);
    Promise.all([
      getListingById(id),
      getDocs(query(collection(db, 'listings', id, 'reviews'), orderBy('createdAt', 'desc'))),
    ]).then(([listingData, reviewsSnap]) => {
      setListing(listingData);
      setReviews(reviewsSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
      if (listingData) {
        incrementViewCount(id).catch(() => {});
        if (listingData.sellerId) {
          getDoc(doc(db, 'users', listingData.sellerId))
            .then((sellerSnap) => {
              if (sellerSnap.exists()) {
                const sellerData = sellerSnap.data();
                setSellerCompletedSalesCount(normalizeSalesCount(sellerData?.completedSalesCount));
                setSellerVerified(sellerData?.sellerStatus === 'approved');
              } else {
                setSellerCompletedSalesCount(0);
                setSellerVerified(false);
              }
            })
            .catch(() => {
              setSellerCompletedSalesCount(0);
              setSellerVerified(false);
            });
        }
      }
    });
  }, [id]);

  if (loading) {
    return (
      <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-konami-light-gray animate-fade-in">
        <Seo
          title="eFootball Account Listing | eHub Market"
          description="View an eFootball account listed by an approved seller in Kenya on eHub Market. Pay by M-Pesa with payment held in escrow."
          path={`/listing/${id}`}
        />
        <div className="max-w-7xl mx-auto px-4 py-6 animate-pulse">
          <div className="h-4 w-52 bg-konami-mid-gray rounded mb-6" />
          <div className="flex flex-col lg:flex-row gap-8">
            <div className="flex-1 space-y-6">
              <div className="aspect-video bg-white/10 rounded-2xl border border-konami-mid-gray" />
              <div className="h-40 bg-white/10 rounded-2xl border border-konami-mid-gray" />
            </div>
            <div className="lg:w-[380px] h-80 bg-white/10 rounded-2xl border border-konami-mid-gray" />
          </div>
        </div>
      </div>
    );
  }
  if (!listing) {
    return (
      <div className="pt-[68px] min-h-screen bg-konami-light-gray flex items-center justify-center px-4">
        <Seo
          title="Listing Not Found | eHub Market"
          description="This eFootball account listing is no longer available on eHub Market."
          path={`/listing/${id}`}
        />
        <NoIndexMeta />
        <div className="card p-8 max-w-md w-full text-center">
          <ShoppingBag size={36} className="mx-auto mb-3 text-konami-text-muted" />
          <p className="font-heading font-bold uppercase text-konami-text mb-2">Listing not found</p>
          <p className="text-sm text-konami-text-muted mb-5">This account may have been sold or removed.</p>
          <Link to="/browse" className="btn-primary inline-flex text-sm">Browse Accounts</Link>
        </div>
      </div>
    );
  }

  const handleToggleSave = async () => {
    if (!currentUser) {
      toast.error('Login to save listings');
      return;
    }
    try {
      const nowSaved = await toggleSaveListing(currentUser.uid, listing);
      setIsSaved(nowSaved);
      toast.success(nowSaved ? 'Saved to your list' : 'Removed from saved');
    } catch {
      toast.error('Failed to save listing');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success('Link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy link');
    }
  };
  const platformInfo = PLATFORMS[listing.platform] || { label: listing.platform };
  const isOwner = currentUser && listing.sellerId === currentUser.uid;
  const photos = listing.photos || [];
  const isSold = listing.status === 'sold';
  const isReserved = listing.status === 'reserved';
  const isUnavailable = isSold || isReserved;

  const fridayDrop = getDropForListing(listing.id) || null;
  const dropLive = fridayDrop?.state === 'live';
  const dropUpcoming = fridayDrop?.state === 'scheduled';
  const effectivePrice = dropLive && fridayDrop ? fridayDrop.dropPrice : listing.price;
  const dropGoLiveLabel = fridayDrop ? `${formatFridayLabel(fridayDrop.fridayDateISO)} (12:00 AM EAT)` : '';

  const linkType = normalizeAccountLinkType(listing.accountLinkType);
  const linkLabel = accountLinkTypeLabel(linkType);
  const linkedElsewhere = requiresUnlinkAcknowledgment(linkType);

  const howItWorksSteps = [
    'Find your desired account and click "Buy Now"',
    'Pay securely via M-Pesa STK Push — approve the prompt on your phone',
    'Your payment is held in escrow. Once confirmed, chat with the seller on WhatsApp from your order page',
    'The seller shares the login details. If Konami asks for a code, the seller receives it by email and sends it to you',
    'Log in, change the email and password, then tell the seller. They tap "Handover done"',
    'Check the account and tap "Confirm, all good" within 30 minutes to release payment',
  ];

  const listingSeoTitle = `${listing.title} — KES ${Number(effectivePrice || 0).toLocaleString('en-KE')} | eHub Market`;
  const listingSeoDescription = `Buy this ${listing.tier ? `${listing.tier} ` : ''}eFootball account on eHub Market for KES ${Number(effectivePrice || 0).toLocaleString('en-KE')}. Pay by M-Pesa. Payment is held in escrow until you confirm the account.`;

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen animate-fade-in" style={{ background: '#F5F5F5' }}>
      <Seo
        title={listingSeoTitle}
        description={listingSeoDescription}
        path={`/listing/${listing.id || id}`}
      />
      {isUnavailable && <NoIndexMeta />}
      {isUnavailable && (
        <div className="py-3" style={{ background: '#C8102E' }}>
          <div className="max-w-7xl mx-auto px-4 flex items-center justify-between">
            <p className="text-sm text-white font-heading font-bold uppercase tracking-wider">
              {isSold ? 'THIS ACCOUNT HAS BEEN SOLD' : 'THIS ACCOUNT IS BEING DELIVERED TO ANOTHER BUYER'}
            </p>
            <Link to="/browse" className="btn-primary text-sm !py-1.5 !px-4">
              Browse Accounts
            </Link>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 py-6">
        <div className="text-sm mb-6" style={{ color: '#6B7280' }}>
          <Link to="/" className="hover:underline" style={{ color: '#003BFF' }}>Home</Link>
          <span className="mx-2">&gt;</span>
          <Link to="/browse" className="hover:underline" style={{ color: '#003BFF' }}>Browse</Link>
          <span className="mx-2">&gt;</span>
          <span style={{ color: '#111111' }}>{listing.title}</span>
        </div>

        <div className="flex flex-col lg:flex-row gap-8">
          <div className="flex-1 min-w-0 space-y-6">
            <div className="card overflow-hidden">
              <div className="relative bg-konami-blue-deep">
                <SafeImage
                  src={photos[selectedPhoto]}
                  alt={listing.title}
                  wrapperClassName="w-full aspect-video"
                  width={1200}
                  loading="eager"
                  fallback={<Circle size={48} style={{ color: 'rgba(255,255,255,0.35)' }} />}
                />
              </div>
              {photos.length > 1 && (
                <div className="flex gap-2 p-3 overflow-x-auto">
                  {photos.map((url, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedPhoto(i)}
                      className="shrink-0 w-20 h-14 rounded-lg overflow-hidden transition-all duration-200"
                      style={{
                        border: i === selectedPhoto ? '2px solid #003BFF' : '2px solid transparent',
                      }}
                    >
                      <SafeImage
                        src={url}
                        wrapperClassName="w-full h-full"
                        width={160}
                        fallback={<Circle size={18} style={{ color: 'rgba(255,255,255,0.35)' }} />}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="card p-6">
              <h1 className="font-heading text-2xl md:text-3xl font-extrabold uppercase mb-3" style={{ color: '#111111' }}>
                {listing.title}
              </h1>

              <div className="flex flex-wrap items-center gap-2 mb-4">
                <TierBadge tier={listing.tier} size="lg" />
                <span className="bg-konami-blue text-white rounded-full px-3 py-1 text-xs font-heading font-bold uppercase tracking-wide">
                  {platformInfo.icon} {platformInfo.label}
                </span>
                {linkLabel && (
                  <span
                    className="rounded-full px-3 py-1 text-xs font-heading font-bold uppercase tracking-wide"
                    style={{
                      background: linkedElsewhere ? '#FFFBEB' : '#F3F4F6',
                      color: linkedElsewhere ? '#92400E' : '#374151',
                      border: `1px solid ${linkedElsewhere ? '#FDE68A' : '#E5E7EB'}`,
                    }}
                  >
                    {linkLabel}
                  </span>
                )}
                <span className="badge-white rounded-full px-3 py-1 text-xs font-heading font-bold uppercase" style={{ border: '1px solid #003BFF' }}>
                  {listing.status.charAt(0).toUpperCase() + listing.status.slice(1)}
                </span>
              </div>

              <div className="flex items-center gap-2 mb-4 flex-wrap">
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-heading font-bold" style={{ background: '#003BFF' }}>
                  {(listing.sellerDisplayName || 'S')[0]}
                </div>
                <Link to={`/seller/${listing.sellerId}`} className="font-heading text-sm font-bold hover:underline" style={{ color: '#003BFF' }}>{listing.sellerDisplayName || 'Unknown Seller'}</Link>
                {listing.sellerRating > 0 && (
                  <span className="text-sm" style={{ color: '#D4AF37' }}>
                    <Star size={14} className="inline -mt-0.5" /> {listing.sellerRating.toFixed(1)}
                  </span>
                )}
                <SellerTierBadge count={sellerCompletedSalesCount} />
                {sellerVerified && (
                  <span className="ml-2 inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-heading font-bold uppercase tracking-wider" style={{ color: '#003BFF', border: '1px solid #003BFF', background: 'rgba(0,59,255,0.08)' }}>
                    <Shield size={10} className="fill-current" />
                    APPROVED SELLER
                  </span>
                )}
              </div>

              <p className="text-xs mb-4" style={{ color: '#6B7280' }}>
                Listed {listing.createdAt ? formatRelativeTime(listing.createdAt) : 'recently'}
              </p>

              <div className="card-accent p-5">
                <h2 className="font-heading text-base font-bold uppercase mb-3" style={{ color: '#003BFF' }}>About This Account</h2>
                <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: '#6B7280' }}>
                  {listing.description || 'No description provided.'}
                </p>

                {linkLabel && (
                  <div
                    className="mt-4 rounded-xl p-4"
                    style={{
                      background: linkedElsewhere ? '#FFFBEB' : '#F5F7FF',
                      border: linkedElsewhere ? '1px solid #FDE68A' : '1px solid #E5E7EB',
                    }}
                  >
                    <p className="text-[11px] font-heading font-bold uppercase tracking-wide mb-1" style={{ color: '#6B7280' }}>
                      How this account is linked
                    </p>
                    <p className="text-sm font-semibold" style={{ color: '#111111' }}>{linkLabel}</p>
                    {linkedElsewhere ? (
                      <p className="text-xs mt-1" style={{ color: '#92400E' }}>
                        This account is linked to {linkLabel}. The seller has confirmed they will unlink it before handover so you can link your own account and play with no issues.
                      </p>
                    ) : (
                      <p className="text-xs mt-1" style={{ color: '#6B7280' }}>
                        This account uses a Konami ID only. There is no Google Play, Apple or Facebook link to remove.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {listing.featuredPlayers?.length > 0 && (
              <div className="card p-6">
                <h2 className="font-heading text-base font-bold uppercase mb-3" style={{ color: '#003BFF' }}>Featured Players</h2>
                <div className="flex flex-wrap gap-2">
                  {listing.featuredPlayers.map((player, i) => (
                    <PlayerBadge key={i} playerName={player} />
                  ))}
                </div>
              </div>
            )}

            <div className="card overflow-hidden">
              <div className="p-6">
                <h2 className="font-heading text-base font-bold uppercase mb-4" style={{ color: '#003BFF' }}>Account Stats</h2>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {statRows.map((row) => {
                    let value;
                    if (row.isCount) {
                      value = listing.featuredPlayers?.length || 0;
                    } else {
                      value = listing[row.key];
                    }
                    return (
                      <div
                        key={row.key}
                        className="rounded-xl p-4 text-center"
                        style={{ background: '#FFFFFF', border: '1px solid #E5E7EB' }}
                      >
                        <p className="text-xs font-heading font-bold uppercase tracking-wide mb-1" style={{ color: '#6B7280' }}>
                          {row.label}
                        </p>
                        <p className="text-lg font-heading font-extrabold" style={{ color: '#111111' }}>
                          {value?.toLocaleString() || '0'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="card p-6">
              <h2 className="font-heading text-base font-bold uppercase mb-4" style={{ color: '#003BFF' }}>
                Buyer Reviews ({reviews.length})
              </h2>
              {reviews.length === 0 ? (
                <p className="text-sm" style={{ color: '#6B7280' }}>No reviews yet.</p>
              ) : (
                <div className="space-y-3">
                  {reviews.map((review) => (
                    <ReviewCard key={review.id} review={review} />
                  ))}
                </div>
              )}
            </div>

            {/* Discussion / Comments Section */}
            <CommentSection listingId={listing.id} sellerId={listing.sellerId} />
          </div>

          <div className="lg:w-[380px] shrink-0">
            <div className="lg:sticky lg:top-24 space-y-4">
              <div className="rounded-2xl p-6 card-blue">
                <p className="text-sm" style={{ color: 'rgba(255,255,255,0.6)' }}>Price</p>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    {dropLive && fridayDrop ? (
                      <>
                        <p className="font-heading text-4xl font-extrabold" style={{ color: '#FFF100' }}>
                          {formatKES(fridayDrop.dropPrice)}
                        </p>
                        <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.6)', textDecoration: 'line-through' }}>
                          Was {formatKES(fridayDrop.regularPrice)}
                        </p>
                      </>
                    ) : (
                      <p className="font-heading text-4xl font-extrabold" style={{ color: '#FFF100' }}>
                        {formatKES(listing.price)}
                      </p>
                    )}
                  </div>
                  <SaveButton
                    listing={listing}
                    isSaved={isSaved}
                    onToggle={handleToggleSave}
                    size="md"
                  />
                </div>
                {isSaved
                  ? <p className="text-white/50 text-xs text-center">Saved to your account</p>
                  : <p className="text-white/50 text-xs text-center">Save for later</p>
                }

                {fridayDrop && (
                  <div
                    className="mb-4 p-3 rounded-xl flex items-start gap-2"
                    style={{
                      background: dropLive ? 'rgba(200,16,46,0.18)' : 'rgba(255,241,0,0.15)',
                      border: `1px solid ${dropLive ? '#C8102E' : 'rgba(255,241,0,0.6)'}`,
                    }}
                  >
                    <span className="mt-0.5 shrink-0" style={{ color: dropLive ? '#C8102E' : '#FFF100' }}>
                      <Flame size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="font-heading text-xs font-extrabold uppercase tracking-wide" style={{ color: '#FFFFFF' }}>
                        Friday Drop {dropLive ? 'LIVE' : 'UPCOMING'}
                      </p>
                      <p className="text-[11px] mt-0.5 leading-snug" style={{ color: 'rgba(255,255,255,0.85)' }}>
                        {dropLive
                          ? `${formatKES(fridayDrop.dropPrice)} now, was ${formatKES(fridayDrop.regularPrice)}`
                          : `Drops ${dropGoLiveLabel}. Pricing shown then.`}
                        {dropLive ? '' : ` Drop price: ${formatKES(fridayDrop.dropPrice)} (was ${formatKES(fridayDrop.regularPrice)}).`}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 mb-4 pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.15)' }}>
                  <Link
                    to={`/seller/${listing.sellerId}`}
                    className="flex items-center gap-3 p-3 rounded-xl
                               bg-white/10 hover:bg-white/20 active:scale-[0.98]
                               border border-white/20 hover:border-white/40
                               transition-all duration-150 group"
                  >
                    <Avatar
                      src={listing.sellerPhotoURL}
                      name={listing.sellerDisplayName || 'S'}
                      size={40}
                      background="#001E7A"
                      className="border-2 border-white/30"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-heading font-bold text-white text-sm uppercase tracking-wide truncate">
                        {listing.sellerDisplayName}
                      </p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <SellerTierBadge count={sellerCompletedSalesCount} />
                        {listing.sellerRating > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-white/70 text-xs">
                            <Star size={11} className="text-yellow-400 fill-yellow-400" />
                            {listing.sellerRating.toFixed(1)}
                          </span>
                        )}
                        <span className="text-white/70 text-xs">
                          {sellerCompletedSalesCount} sale{sellerCompletedSalesCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                    <ChevronRight size={16} className="text-white/50 group-hover:text-white transition-colors" />
                  </Link>
                </div>
                <p className="text-white/40 text-[11px] text-center mt-1">
                  Tap to view seller profile and reviews
                </p>

                <div className="flex items-center justify-between gap-3 mb-4 pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.15)' }}>
                  <span className="text-white/60 text-sm">
                    {listing.viewCount || 0} view{listing.viewCount === 1 ? '' : 's'}
                  </span>
                  <button
                    onClick={handleCopyLink}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 hover:border-white/40 text-white/80 hover:text-white text-xs font-medium transition-all duration-150"
                    title="Copy listing link"
                  >
                    {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                    <span>{copied ? 'Copied' : 'Share'}</span>
                  </button>
                </div>

                {isUnavailable ? (
                  <div className="space-y-3">
                    <div className="rounded-xl p-4 text-center" style={{ background: 'rgba(200,16,46,0.2)' }}>
                      <p className="text-sm font-heading font-bold" style={{ color: '#C8102E' }}>
                        {isSold ? 'SOLD - Not available' : 'RESERVED - Completing delivery'}
                      </p>
                    </div>
                    <Link to="/browse" className="btn-secondary w-full text-center text-sm block !border-white/40 !text-white/80">
                      Browse Other Accounts
                    </Link>
                  </div>
                ) : isOwner ? (
                  <div className="mb-4">
                    <p className="text-sm text-white/60 mb-3">This is your listing</p>
                    <Link to={`/transfer-room/edit/${listing.id}`} className="btn-secondary w-full text-center text-sm block">
                      Edit Listing
                    </Link>
                  </div>
                ) : !currentUser ? (
                  <Link to="/login" className="btn-primary w-full text-lg py-4 mb-4 block text-center">
                    Login to Buy
                  </Link>
                ) : dropUpcoming ? (
                  <div className="mb-4">
                    <button
                      disabled
                      className="btn-primary w-full text-lg py-4 opacity-70 cursor-not-allowed"
                      title={`Available ${dropGoLiveLabel} – 11:59 PM EAT`}
                    >
                      Friday Drop - {formatKES(effectivePrice)}
                    </button>
                  </div>
                ) : (
                  <div className="mb-4">
                    <BuyNowButton listing={listing} effectivePrice={effectivePrice} />
                    <p className="text-white/40 text-[11px] text-center mt-2">
                      Secured by ZetuPay · M-Pesa STK Push
                    </p>
                  </div>
                )}

                {/* SECURITY: no public seller WhatsApp/phone link. Contact
                    details are revealed only to the buyer once an order
                    reaches the delivery stage (see OrderDetailPage). */}

                <div className="rounded-xl p-3 flex items-start gap-2 mb-4" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <Shield size={16} className="text-[#FFF100] mt-0.5 shrink-0" />
                  <p className="text-xs" style={{ color: 'rgba(255,255,255,0.85)' }}>
                    Escrow protected — payment held until you confirm
                  </p>
                </div>

                <div className="pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.12)' }}>
                  <p className="text-white/40 text-[11px] uppercase tracking-widest font-heading mb-3 text-center">
                    Payment Methods
                  </p>
                  <div className="flex items-center justify-center gap-3 flex-wrap">
                    <div className="bg-white/10 rounded-lg px-3 py-1.5 text-white/70 text-xs font-medium">Mobile Money</div>
                    <div className="bg-white/10 rounded-lg px-3 py-1.5 text-white/70 text-xs font-medium">Visa / Mastercard</div>
                    <div className="bg-white/10 rounded-lg px-3 py-1.5 text-white/70 text-xs font-medium">Bank Transfer</div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl overflow-hidden bg-white shadow-card border border-konami-mid-gray">
                <button
                  onClick={() => setShowSteps(!showSteps)}
                  className="w-full flex items-center justify-between p-4 text-sm font-heading font-bold uppercase transition-colors"
                  style={{ color: '#003BFF' }}
                >
                  How does this work?
                  {showSteps ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {showSteps && (
                  <div className="px-4 pb-4 space-y-2">
                    {howItWorksSteps.map((step, i) => (
                      <div key={i} className="flex items-start gap-2 text-sm" style={{ color: '#6B7280' }}>
                        <span className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-heading font-bold text-white shrink-0 mt-0.5"
                          style={{ background: '#003BFF' }}>
                          {i + 1}
                        </span>
                        {step}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
