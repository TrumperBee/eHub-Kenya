import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  markSupportMessageRead,
  markSupportMessagesRead,
  subscribeToSupportMessages,
} from '../services/adminMessagingService';

/**
 * Live list of admin -> user support messages. Optionally filters to one order
 * on the order detail page. Read state is stored on adminMessages.readAt.
 */
export function useSupportMessages({ orderId = null, max = 100 } = {}) {
  const { currentUser } = useAuth();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!currentUser?.uid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when signed out
      setMessages([]);
      setLoading(false);
      setError('');
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError('');
    const unsubscribe = subscribeToSupportMessages(
      currentUser.uid,
      (items) => {
        if (!active) return;
        const filtered = orderId
          ? items.filter((item) => item.orderId === orderId)
          : items;
        setMessages(filtered);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        console.warn('Support messages subscription error:', err?.code || err?.message);
        setError('Could not load your messages from eHub right now.');
        setLoading(false);
      },
      max
    );

    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [currentUser?.uid, orderId, max, reloadTick]);

  const markRead = useCallback(async (messageId) => {
    try {
      await markSupportMessageRead(messageId);
      return true;
    } catch (err) {
      console.error('Mark support message read error:', err);
      return false;
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await markSupportMessagesRead(messages);
      return true;
    } catch (err) {
      console.error('Mark all support messages read error:', err);
      return false;
    }
  }, [messages]);

  const reload = useCallback(() => setReloadTick((tick) => tick + 1), []);
  const unreadCount = messages.filter((message) => !message.readAt).length;

  return {
    messages,
    loading,
    error,
    unreadCount,
    markRead,
    markAllRead,
    reload,
  };
}
