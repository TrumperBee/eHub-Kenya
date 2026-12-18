import TableSkeleton from '../../components/admin/TableSkeleton';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Star } from 'lucide-react';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/admin/AdminLayout';
import AdminMessageModal from './components/AdminMessageModal';
import { getAllSellers, removeSeller } from '../../services/usersService';
import { formatDate } from '../../utils/formatters';

export default function AdminSellersPage() {
  const [sellers, setSellers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [messageTarget, setMessageTarget] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    getAllSellers().then(setSellers).finally(() => setLoading(false));
  }, []);

  const handleRemove = async (uid, displayName) => {
    setActionLoading(true);
    try {
      await removeSeller(uid);
      setSellers(prev => prev.filter(s => s.uid !== uid));
      toast.success(`Removed ${displayName || 'seller'} from seller access`);
      setConfirmRemove(null);
    } catch {
      toast.error('Failed to remove seller');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <AdminLayout>
      <h2 className="font-heading text-xl font-bold text-konami-text mb-6">Manage Sellers</h2>

      {loading ? (
        <TableSkeleton />
      ) : sellers.length === 0 ? (
        <p className="text-konami-text-muted text-sm">No approved sellers yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-full">
            <thead>
              <tr className="border-b border-konami-mid-gray text-left">
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Name</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Email</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Display Name</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Rating</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Sales</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Joined</th>
                <th className="pb-3 text-xs font-semibold uppercase tracking-wider text-konami-text-muted">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-konami-mid-gray">
              {sellers.map((seller) => (
                <tr key={seller.uid} className="hover:bg-konami-light-gray transition-colors">
                  <td className="py-3 text-sm text-konami-text">{seller.displayName || '-'}</td>
                  <td className="py-3 text-sm text-konami-text-dim">{seller.email}</td>
                  <td className="py-3 text-sm text-konami-text">{seller.sellerDisplayName || '-'}</td>
                  <td className="py-3 text-sm text-konami-gold">{seller.sellerRating ? <><Star size={12} className="inline" /> {seller.sellerRating}</> : '-'}</td>
                  <td className="py-3 text-sm text-konami-text">{seller.totalSales || 0}</td>
                  <td className="py-3 text-sm text-konami-text-dim">{formatDate(seller.createdAt)}</td>
                  <td className="py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setMessageTarget(seller)}
                        disabled={!seller.uid}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ background: '#003BFF' }}
                      >
                        <MessageCircle size={13} />
                        Message
                      </button>
                      <Link to={`/hub-command-af29x/listings`} className="px-3 py-1.5 text-xs font-medium bg-konami-light-gray text-konami-text rounded-lg hover:bg-gray-200 border border-konami-mid-gray transition-colors">
                        View Listings
                      </Link>
                      {confirmRemove === seller.uid ? (
                        <div className="flex gap-1">
                          <button onClick={() => handleRemove(seller.uid, seller.displayName)} disabled={actionLoading} className="px-2 py-1.5 text-xs font-medium bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50">
                            {actionLoading ? '...' : 'Confirm'}
                          </button>
                          <button onClick={() => setConfirmRemove(null)} className="px-2 py-1.5 text-xs font-medium bg-konami-light-gray text-konami-text rounded-lg hover:bg-gray-200 border border-konami-mid-gray">
                            No
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => setConfirmRemove(seller.uid)} className="px-3 py-1.5 text-xs font-medium bg-red-600/20 text-red-500 rounded-lg hover:bg-red-600/30 border border-red-400/30 transition-colors">
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {messageTarget && (
        <AdminMessageModal
          theme="light"
          parties={[
            {
              role: 'seller',
              uid: messageTarget.uid,
              name:
                messageTarget.sellerDisplayName ||
                messageTarget.displayName ||
                messageTarget.username ||
                'Seller',
              username: messageTarget.username || '',
              email: messageTarget.email || '',
            },
          ]}
          initialRole="seller"
          onClose={() => setMessageTarget(null)}
        />
      )}

      {confirmRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setConfirmRemove(null)}>
          <div className="bg-white border border-konami-mid-gray rounded-2xl p-6 max-w-md mx-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-heading text-lg font-bold text-konami-text mb-3">Remove Seller Access</h3>
            <p className="text-sm text-konami-text-muted mb-4">
              This will remove this seller's access. Their existing listings will be hidden. This action can be reversed.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmRemove(null)} className="btn-outline flex-1 text-sm py-2.5">
                Cancel
              </button>
              <button onClick={() => handleRemove(confirmRemove, '')} disabled={actionLoading} className="btn-primary flex-1 text-sm py-2.5 bg-konami-red hover:bg-konami-red-hover">
                {actionLoading ? 'Processing...' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
