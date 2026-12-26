import { useEffect } from 'react';
import { absoluteSiteUrl } from '../../utils/site';

const HEAD_META = [
  ['name', 'description'],
  ['name', 'title'],
  ['property', 'og:title'],
  ['property', 'og:description'],
  ['property', 'og:url'],
  ['property', 'og:type'],
  ['name', 'twitter:title'],
  ['name', 'twitter:description'],
  ['name', 'twitter:url'],
];

function readMeta(attribute, key) {
  const tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  return tag ? { tag, content: tag.getAttribute('content') } : null;
}

function writeMeta(attribute, key, content) {
  if (!content) return;
  let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function restoreMeta(attribute, key, previous) {
  const tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) return;
  if (!previous || previous.content === null) {
    tag.remove();
  } else {
    tag.setAttribute('content', previous.content);
  }
}

function readCanonical() {
  const link = document.head.querySelector('link[rel="canonical"]');
  return link ? { existed: true, href: link.getAttribute('href') } : { existed: false, href: null };
}

function ensureCanonical() {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  return link;
}

function restoreCanonical(previous) {
  const link = document.head.querySelector('link[rel="canonical"]');
  if (!link) return;
  if (!previous.existed) link.remove();
  else if (previous.href !== null) link.setAttribute('href', previous.href);
}

/**
 * Per-route title, description, canonical and optional JSON-LD.
 *
 * The app is a client-rendered Vite SPA, so route metadata is applied to the
 * document head on mount and restored when leaving the route (every route has
 * its own Seo component, or the build-time prerendered head for non-JS
 * crawlers). JSON-LD passed here is owned by this component and removed when
 * leaving the route; the Organization and WebSite blocks in index.html are
 * never duplicated.
 */
export default function Seo({ title, description, path = '/', canonical, type = 'website', jsonLd = null }) {
  const canonicalUrl = absoluteSiteUrl(canonical || path);
  const jsonLdString = jsonLd ? JSON.stringify(jsonLd).replace(/</g, '\\u003c') : '';

  useEffect(() => {
    const previousTitle = document.title;
    const previousMeta = new Map(
      HEAD_META.map(([attribute, key]) => [`${attribute}:${key}`, readMeta(attribute, key)])
    );
    const previousCanonical = readCanonical();

    if (title) document.title = title;

    writeMeta('name', 'description', description);
    writeMeta('name', 'title', title);
    writeMeta('property', 'og:title', title);
    writeMeta('property', 'og:description', description);
    writeMeta('property', 'og:url', canonicalUrl);
    writeMeta('property', 'og:type', type);
    writeMeta('name', 'twitter:title', title);
    writeMeta('name', 'twitter:description', description);
    writeMeta('name', 'twitter:url', canonicalUrl);
    ensureCanonical().setAttribute('href', canonicalUrl);

    const scriptId = 'seo-route-jsonld';
    let script = null;
    if (jsonLdString) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.id = scriptId;
      script.textContent = jsonLdString;
      document.head.appendChild(script);
    }

    return () => {
      if (script) script.remove();
      document.title = previousTitle;
      for (const [attribute, key] of HEAD_META) {
        restoreMeta(attribute, key, previousMeta.get(`${attribute}:${key}`));
      }
      restoreCanonical(previousCanonical);
    };
  }, [title, description, canonicalUrl, type, jsonLdString]);

  return null;
}
