export const SITE_URL = 'https://www.ehubmarket.me';
export const SITE_NAME = 'eHub Market';
export const OPERATOR_NAME = 'Victor Ochieng';
export const OPERATOR_STUDIO = 'AEGIS Labs';
export const OPERATOR_LOCATION = 'Nairobi, Kenya';
export const LAUNCH_LABEL = 'June 2026';
export const SUPPORT_EMAIL = 'ochiengv250@gmail.com';
export const WHATSAPP_NUMBER = '+254713079528';
export const WHATSAPP_LINK = 'https://wa.me/254713079528';

export const SOCIAL_LINKS = [
  { label: 'GitHub', href: 'https://github.com/TrumperBee' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/trumperbee/' },
  { label: 'Instagram', href: 'https://www.instagram.com/ig_link_404._Victor' },
  { label: 'WhatsApp', href: WHATSAPP_LINK },
];

/** Absolute URL on the canonical production origin (https, www, no query). */
export function absoluteSiteUrl(value = '/') {
  if (!value) return `${SITE_URL}/`;
  if (/^https?:\/\//i.test(value)) return value;
  if (value === '/') return `${SITE_URL}/`;
  return `${SITE_URL}${value.startsWith('/') ? value : `/${value}`}`;
}

/** Flattened FAQ entries used by both the visible page and FAQPage JSON-LD. */
export function buildFaqPageJsonLd(categories) {
  const questions = (Array.isArray(categories) ? categories : []).flatMap((category) =>
    Array.isArray(category?.questions) ? category.questions : []
  );
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: questions
      .filter((item) => item && item.q && item.a)
      .map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
  };
}
