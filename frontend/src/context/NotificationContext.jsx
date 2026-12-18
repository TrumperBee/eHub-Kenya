/* eslint-disable react-refresh/only-export-components -- context module exports the provider and its hook */
import { createContext, useContext, useState, useEffect } from 'react';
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
import { db } from '../services/firebase';
import { useAuth } from './AuthContext';

const NotificationContext = createContext(null);

const timestampMs = (value) => {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const notificationRef = (uid, notification) =>
  notification._source === 'userNotifications'
    ? doc(db, 'users', uid, 'notifications', notification.id)
    : doc(db, 'notifications', notification.id);

const sortNewestFirst = (items) =>
  items.slice().sort((a, b) => timestampMs(b.createdAt) - timestampMs(a.createdAt));

export function NotificationProvider({ children }) {
  const { currentUser } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!currentUser) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the feed when signed out
      setNotifications([]);
      setUnreadCount(0);
      return undefined;
    }

    const uid = currentUser.uid;
    let topItems = [];
    let supportItems = [];

    const publish = () => {
      const merged = sortNewestFirst([
        ...topItems.map((item) => ({ ...item, _source: 'notifications' })),
        ...supportItems.map((item) => ({ ...item, _source: 'userNotifications' })),
      ]).slice(0, 25);
      setNotifications(merged);
      setUnreadCount(merged.filter((item) => !item.read).length);
    };

    const topQuery = query(
      collection(db, 'notifications'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );

    const topUnsub = onSnapshot(
      topQuery,
      (snap) => {
        topItems = snap.docs.map((item) => ({ id: item.id, ...item.data() }));
        publish();
      },
      (err) => {
        console.warn('Notifications subscription error:', err.code);
      }
    );

    // Messages from eHub Market Support are also written to the user's nested
    // notification feed by the backend. Reading it here keeps the bell badge in
    // step with the Inbox and makes support notices clickable from the bell.
    const supportQuery = query(
      collection(db, 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(20)
    );

    const supportUnsub = onSnapshot(
      supportQuery,
      (snap) => {
        supportItems = snap.docs.map((item) => ({ id: item.id, ...item.data() }));
        publish();
      },
      (err) => {
        console.warn('Support notification subscription error:', err.code);
      }
    );

    return () => {
      topUnsub();
      supportUnsub();
    };
  }, [currentUser]);

  const markAsRead = async (notificationId) => {
    const uid = currentUser?.uid;
    if (!uid) return;
    const notification = notifications.find((item) => item.id === notificationId);
    try {
      await updateDoc(notificationRef(uid, notification || { id: notificationId }), {
        read: true,
      });
      if (notification?.type === 'support' && notification.adminMessageId) {
        await updateDoc(doc(db, 'adminMessages', notification.adminMessageId), {
          readAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (err) {
      console.error('Mark as read error:', err);
    }
  };

  const markAllAsRead = async () => {
    const uid = currentUser?.uid;
    if (!uid) return;
    const unread = notifications.filter((item) => !item.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((item) => {
        batch.update(notificationRef(uid, item), { read: true });
      });
      await batch.commit();

      const supportMessageIds = [
        ...new Set(
          unread
            .filter((item) => item.type === 'support' && item.adminMessageId)
            .map((item) => item.adminMessageId)
        ),
      ];
      await Promise.all(
        supportMessageIds.map((messageId) =>
          updateDoc(doc(db, 'adminMessages', messageId), {
            readAt: serverTimestamp(),
          }).catch(() => {})
        )
      );
    } catch (err) {
      console.error('Mark all as read error:', err);
    }
  };

  return (
    <NotificationContext.Provider value={{ notifications, unreadCount, markAsRead, markAllAsRead }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used within NotificationProvider');
  return context;
}
