import axios from 'axios';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { BACKEND_URL } from '../utils/constants';

// Shared support messaging client used by BOTH admin dashboards (send) and the
// user-side Inbox / order page (read + mark read). The backend decides who may
// call POST /api/admin/messages from the Firebase ID token (super admin email
// or marketplaceAdmin custom claim).

const authHeaders = async () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  if (!token) throw new Error('Not authenticated');
  return { Authorization: `Bearer ${token}` };
};

export const sendAdminMessage = async ({ toUid, recipientRole, orderId, body }) => {
  const payload = {
    toUid,
    recipientRole,
    body,
  };
  const trimmedOrderId = String(orderId || '').trim();
  if (trimmedOrderId) payload.orderId = trimmedOrderId;

  const { data } = await axios.post(`${BACKEND_URL}/api/admin/messages`, payload, {
    headers: await authHeaders(),
  });
  if (data && data.success === false) {
    throw new Error(data.error || 'Message could not be sent.');
  }
  return data;
};

export const subscribeToSupportMessages = (uid, onData, onError, max = 100) => {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'adminMessages'),
    where('toUid', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(max)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((item) => ({ id: item.id, ...item.data() }))),
    onError
  );
};

// The support notification uses the adminMessages document id, so marking the
// message read can also clear the matching bell notification in one step.
const markSupportNotificationRead = async (messageId) => {
  const uid = auth.currentUser?.uid;
  if (!uid || !messageId) return;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', messageId), { read: true });
  } catch {
    // Notification may already be gone; the message read state is what matters.
  }
};

export const markSupportMessageRead = async (messageId) => {
  if (!messageId) return;
  await updateDoc(doc(db, 'adminMessages', messageId), {
    readAt: serverTimestamp(),
  });
  await markSupportNotificationRead(messageId);
};

export const markSupportMessagesRead = async (messages = []) => {
  const unread = (Array.isArray(messages) ? messages : []).filter(
    (message) => message?.id && !message.readAt
  );
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  unread.forEach((message) => {
    batch.update(doc(db, 'adminMessages', message.id), {
      readAt: serverTimestamp(),
    });
  });
  await batch.commit();
  await Promise.all(unread.map((message) => markSupportNotificationRead(message.id)));
};
