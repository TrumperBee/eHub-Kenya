// SECURITY: the admin identity is configured per environment so a staging or
// production deployment can pin its own admin account. The literal is only a
// local-development fallback.
const envAdminEmail = (import.meta.env?.VITE_ADMIN_EMAIL || '').trim();
export const ADMIN_EMAIL = envAdminEmail || 'ochiengv250@gmail.com';
export const ADMIN_ROUTE = '/hub-command-af29x';
export const MA_ROUTE = '/marketplace-admin';

export const TIERS = {
  bronze:    { label: 'Bronze',    color: '#CD7F32', glow: 'rgba(205,127,50,0.3)'   },
  silver:    { label: 'Silver',    color: '#C0C0C0', glow: 'rgba(192,192,192,0.3)'  },
  gold:      { label: 'Gold',      color: '#D4AF37', glow: 'rgba(212,175,55,0.4)'   },
  legendary: { label: 'Legendary', color: '#9B59B6', glow: 'rgba(155,89,182,0.5)'   },
};

export const PLATFORMS = {
  android: { label: 'Android', icon: 'smartphone' },
  ios:     { label: 'iOS',     icon: 'smartphone' },
  both:    { label: 'Both',    icon: 'smartphone' },
};

// Status labels/colors are owned by ONE file: utils/orderMachine.js (ORDER_STATES).
// Re-exporting here means every page that treats ORDER_STATUS as a label map
// reads the SAME object the machine gates — no second label truth can drift.
export { ORDER_STATUS, ORDER_STATES } from './orderMachine.js';

export const SELLER_TIERS_FILTER = [
  { value: 'new_seller', label: 'NEW SELLER (0-2)', color: '#6B7280' },
  { value: 'rising', label: 'RISING (3-9)', color: '#003BFF' },
  { value: 'trusted', label: 'TRUSTED (10-24)', color: '#F97316' },
  { value: 'elite', label: 'ELITE (25-49)', color: '#7C3AED' },
  { value: 'top_seller', label: 'TOP SELLER (50+)', color: '#CA8A04' },
];

// API origin. Production builds call this site's own origin (/api/*) and the
// Vercel rewrite in vercel.json proxies to the Render backend. Browsers on
// some networks cannot reach *.onrender.com directly (connection timeouts),
// and same-origin requests also avoid CORS. Local dev talks to the backend
// directly via VITE_BACKEND_URL or localhost:5000.
const envBackendUrl = (import.meta.env?.VITE_BACKEND_URL || '').trim();
export const BACKEND_URL = import.meta.env?.PROD
  ? ''
  : (envBackendUrl || 'http://localhost:5000');
