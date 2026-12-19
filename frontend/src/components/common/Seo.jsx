import { useEffect } from 'react';
import { absoluteSiteUrl } from '../../utils/site';

function upsertMeta(attribute, key, content) {
  if (!content) return;
  let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonical(href) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

/**
 * Per-route title, description, canonical and optional JSON-LD.
 *
 * The app is a client-rendered Vite SPA, so route metadata is applied to the
 * document head on mount and whenever the route data changes. JSON-LD passed
 * here is owned by this component and removed when leaving the route; the
 * Organization and WebSite blocks in index.html are never duplicated.
 */
export default function Seo({ title, description, path = '/', canonical, type = 'website', jsonLd = null }) {
  const canonicalUrl = absoluteSiteUrl(canonical || path);
  const jsonLdString = jsonLd ? JSON.stringify(jsonLd).replace(/</g, '\\u003c') : '';

  useEffect(() => {
    if (title) document.title = title;

    upsertMeta('name', 'description', description);
    upsertMeta('name', 'title', title);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:type', type);
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);
    upsertMeta('name', 'twitter:url', canonicalUrl);
    upsertCanonical(canonicalUrl);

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
    };
  }, [title, description, canonicalUrl, type, jsonLdString]);

  return null;
}
