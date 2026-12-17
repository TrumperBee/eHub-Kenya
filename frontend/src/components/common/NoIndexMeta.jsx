import { useEffect } from 'react';

/**
 * Adds <meta name="robots" content="noindex, nofollow"> to the document head
 * while the page is mounted. Used on the private admin pages so they are never
 * indexed or followed by search engines.
 */
export default function NoIndexMeta() {
  useEffect(() => {
    const existing = Array.from(document.head.querySelectorAll('meta[name="robots"]'));
    // Remember any page-level robots tag so we can restore it on unmount.
    const previous = existing.map((tag) => ({ tag, content: tag.getAttribute('content') }));

    previous.forEach(({ tag }) => tag.setAttribute('content', 'noindex, nofollow'));
    let created = null;
    if (previous.length === 0) {
      created = document.createElement('meta');
      created.setAttribute('name', 'robots');
      created.setAttribute('content', 'noindex, nofollow');
      document.head.appendChild(created);
    }

    return () => {
      if (created) {
        created.remove();
      } else {
        previous.forEach(({ tag, content }) => {
          if (content === null) tag.removeAttribute('content');
          else tag.setAttribute('content', content);
        });
      }
    };
  }, []);

  return null;
}
