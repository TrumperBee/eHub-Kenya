import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { doc, getDoc, collection, query, where, orderBy, getDocs } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../utils/formatters';
import { normalizeSalesCount } from '../../utils/sellerTier';
import SellerTierBadge from '../../components/common/SellerTierBadge';
import ListingCard from '../../components/listings/ListingCard';
import Avatar from '../../components/common/Avatar';
import ReviewCard from '../../components/reviews/ReviewCard';
import ReviewForm from '../../components/reviews/ReviewForm';
import Seo from '../../components/common/Seo';
import NoIndexMeta from '../../components/common/NoIndexMeta';
import { Star, ShieldCheck, Star as StarIcon } from 'lucide-react';

const fetchSellerReviews = async (sellerId) => {
  const q = query(collection(db, 'users', sellerId, 'reviews'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
};

export default function SellerPublicProfilePage() {
  const { sellerId } = useParams();
  const { currentUser, userProfile } = useAuth();
  const [seller, setSeller] = useState(null);
  const [listings, setListings] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showReviewModal, setShowReviewModal] = useState(false);

  useEffect(() => {
    if (!sellerId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset before the one-time seller fetch
    setLoading(true);

    const fetchSeller = getDoc(doc(db, 'users', sellerId));
    const fetchListings = getDocs(
      query(
        collection(db, 'listings'),
        where('sellerId', '==', sellerId),
        where('status', '==', 'active'),
        orderBy('createdAt', 'desc')
      )
    );

    Promise.all([fetchSeller, fetchListings]).then(([sellerSnap, listingsSnap]) => {
      if (sellerSnap.exists()) {
        setSeller({ id: sellerSnap.id, ...sellerSnap.data() });
      } else {
        setSeller(null);
      }
      setListings(listingsSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
  }, [sellerId]);

  // One-time getDocs read (no onSnapshot) for crawler-friendly public pages.
  useEffect(() => {
    if (!sellerId) return undefined;
    let active = true;
    fetchSellerReviews(sellerId)
      .then((items) => {
        if (active) setReviews(items);
      })
      .catch((err) => {
        console.warn('Reviews fetch error:', err?.code || err);
        if (active) setReviews([]);
      });
    return () => {
      active = false;
    };
  }, [sellerId]);

  if (loading) {
    return (
      <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-[#F5F5F5] animate-fade-in">
        <Seo
          title="Seller Profile | eHub Market"
          description="View an approved eFootball account seller on eHub Market in Kenya."
          path={`/seller/${sellerId}`}
        />
        <div className="max-w-5xl mx-auto px-4 py-6 space-y-6 animate-pulse">
          <div className="h-4 w-40 bg-konami-mid-gray rounded" />
          <div className="h-36 bg-white/10 rounded-2xl border border-konami-mid-gray" />
          <div className="h-28 bg-white/10 rounded-2xl border border-konami-mid-gray" />
        </div>
      </div>
    );
  }
  if (!seller) {
    return (
      <div className="pt-[68px] min-h-screen bg-[#F5F5F5] flex items-center justify-center px-4">
        <Seo
          title="Seller Not Found | eHub Market"
          description="This seller profile is not available on eHub Market."
          path={`/seller/${sellerId}`}
        />
        <NoIndexMeta />
        <p className="text-[#6B7280]">Seller not found.</p>
      </div>
    );
  }

  const totalRating = seller.sellerRating || 0;
  const totalReviews = seller.sellerTotalRatings || 0;
  const completedSalesCount = normalizeSalesCount(seller.completedSalesCount);

  const handleReviewSuccess = () => {
    setShowReviewModal(false);
    if (!sellerId) return;
    fetchSellerReviews(sellerId)
      .then(setReviews)
      .catch(() => {});
  };

  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] pb-20 md:pb-0 min-h-screen bg-[#F5F5F5] animate-fade-in">
      <Seo
        title={`${seller.sellerDisplayName || seller.displayName || 'Seller'} | eFootball Account Seller | eHub Market`}
        description={`View ${seller.sellerDisplayName || seller.displayName || 'this seller'}'s approved eFootball account listings and reviews on eHub Market in Kenya. Pay by M-Pesa with payment held in escrow.`}
        path={`/seller/${sellerId}`}
      />
      <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        <div className="text-sm mb-4" style={{ color: '#6B7280' }}>
          <Link to="/" className="hover:underline" style={{ color: '#003BFF' }}>Home</Link>
          <span className="mx-2">&gt;</span>
          <span style={{ color: '#111111' }}>{seller.sellerDisplayName || seller.displayName || 'Seller'}</span>
        </div>

        <div className="rounded-2xl p-6 md:p-8" style={{ background: '#003BFF' }}>
          <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
            <Avatar
              src={seller.photoURL}
              name={seller.sellerDisplayName || seller.displayName || 'S'}
              size={80}
              background="#001E7A"
              textClassName="text-2xl"
            />
            <div className="space-y-1.5">
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="font-heading text-2xl md:text-[28px] font-extrabold text-white">
                  {seller.sellerDisplayName || seller.displayName || 'Unknown Seller'}
                </h1>
                <SellerTierBadge count={completedSalesCount} />
                {seller.sellerApproved && (
                  <span className="inline-flex items-center gap-1 text-xs font-heading font-bold text-white px-2.5 py-0.5 rounded-full"
                    style={{ background: '#10B981' }}>
                    <ShieldCheck size={12} />
                    Approved Seller
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1">
                  <Star size={16} color="#FFF100" fill="#FFF100" />
                  <span className="font-heading font-bold text-white">
                    {totalRating > 0 ? totalRating.toFixed(1) : '0.0'}
                  </span>
                  <span className="text-white/60 text-sm">
                    ({totalReviews} {totalReviews === 1 ? 'review' : 'reviews'})
                  </span>
                </div>
                <span className="w-1 h-1 rounded-full" style={{ background: 'rgba(255,255,255,0.35)' }} />
                <span className="text-white/60 text-sm">
                  Member since {formatDate(seller.createdAt)}
                </span>
              </div>
              <p className="text-sm text-white/70">
                {completedSalesCount} {completedSalesCount === 1 ? 'account' : 'accounts'} sold
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="font-heading font-bold text-sm uppercase mb-3" style={{ color: '#003BFF' }}>
            About This Seller
          </h2>
          {seller.sellerBio ? (
            <p className="text-[15px] leading-relaxed" style={{ color: '#374151' }}>{seller.sellerBio}</p>
          ) : (
            <p className="text-sm italic" style={{ color: '#9CA3AF' }}>This seller hasn't added a bio yet.</p>
          )}
        </div>

        <div>
          <h2 className="font-heading text-2xl font-extrabold mb-5" style={{ color: '#111111' }}>
            Listings by {seller.sellerDisplayName || seller.displayName}
          </h2>
          {listings.length === 0 ? (
            <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
              <p style={{ color: '#6B7280' }}>This seller has no active listings right now.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {listings.map(listing => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-heading text-2xl font-extrabold" style={{ color: '#111111' }}>
                What Buyers Say
              </h2>
              <p className="text-sm" style={{ color: '#6B7280' }}>
                {reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}
              </p>
            </div>
            {!currentUser && (
              <Link to="/login" className="btn-blue text-sm px-4 py-2">
                Login to Write a Review
              </Link>
            )}
            {currentUser && currentUser.uid === sellerId && (
              <span className="text-white/40 text-xs">You cannot review yourself</span>
            )}
            {currentUser && currentUser.uid !== sellerId && (
              <button onClick={() => setShowReviewModal(true)} className="btn-blue text-sm px-4 py-2">
                <StarIcon size={14} className="mr-1.5" /> Write a Review
              </button>
            )}
          </div>

          {reviews.length === 0 ? (
            <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
              <p style={{ color: '#6B7280' }}>No reviews yet.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {reviews.map((review) => (
                <ReviewCard key={review.id} review={review} />
              ))}
            </div>
          )}
        </div>
      </div>

      {showReviewModal && (
        <ReviewForm
          sellerId={sellerId}
          sellerDisplayName={seller.sellerDisplayName || seller.displayName}
          currentUser={currentUser}
          userProfile={userProfile}
          onClose={() => setShowReviewModal(false)}
          onSuccess={handleReviewSuccess}
        />
      )}
    </div>
  );
}
