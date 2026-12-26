// Post-build static prerender for crawlers that do not execute JavaScript.
//
// Vite builds the SPA into dist/index.html. This script writes per-route HTML
// files with route-specific <title>, description, canonical, robots meta, a
// crawlable H1/intro block and a <noscript> fallback. React still mounts the
// full app on top and removes the static fallback shell (see src/main.jsx).
//
// Run automatically by the npm "postbuild" hook after `vite build`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');
const SITE_URL = 'https://www.ehubmarket.me';

const PUBLIC_LINKS = [
  ['/browse', 'Browse accounts'],
  ['/how-it-works', 'How It Works'],
  ['/about', 'About eHub Market'],
];

// Route metadata. Titles/descriptions mirror the <Seo> props on each page so
// the HTML source and the client-rendered head agree.
const ROUTES = {
  '/': {
    title: "eHub Market - Kenya's eFootball Account Marketplace",
    description:
      'Buy and sell eFootball accounts in Kenya. Pay with M-Pesa. Your payment is held in escrow until you confirm the account is yours. Sellers are approved before listing.',
    h1: 'Buy and Sell eFootball Accounts in Kenya',
    intro:
      "eHub Market is Kenya's eFootball account marketplace. Pay with M-Pesa — your payment is held in escrow until you confirm the account is yours, and sellers are approved before listing.",
    index: true,
  },
  '/browse': {
    title: 'Browse eFootball Accounts in Kenya | eHub Market',
    description:
      'Browse eFootball accounts listed by approved sellers in Kenya. Pay with M-Pesa. Your payment is held in escrow until you confirm the account is yours.',
    h1: 'Browse eFootball Accounts in Kenya',
    intro:
      'Browse eFootball accounts listed by approved sellers in Kenya. Pay with M-Pesa. Your payment is held in escrow until you confirm the account is yours.',
    index: true,
  },
  '/how-it-works': {
    title: 'How eHub Market Works | M-Pesa Escrow and Handover',
    description:
      'See how buying an eFootball account works on eHub Market: pay by M-Pesa, payment held in escrow, handover on WhatsApp, a 30-minute checking window, then the seller is paid.',
    h1: 'How eHub Market Works',
    intro:
      'Buying an eFootball account on eHub Market is simple: pay by M-Pesa, your payment is held in escrow, the seller shares the account login, you get a 30-minute checking window, then the seller is paid.',
    index: true,
  },
  '/faq': {
    title: 'eFootball Account FAQ | Escrow, Sellers and Fees | eHub Market',
    description:
      'Answers about buying eFootball accounts in Kenya, how M-Pesa escrow works, seller approval, platform fees and what to do if an account does not work.',
    h1: 'eFootball Account FAQ',
    intro:
      'Answers about buying eFootball accounts in Kenya, how M-Pesa escrow works, seller approval, platform fees and what to do if an account does not work.',
    index: true,
  },
  '/about': {
    title: 'About eHub Market | Escrow, Seller Approval and Support in Kenya',
    description:
      'eHub Market is operated by Victor Ochieng under AEGIS Labs in Nairobi, Kenya. See how M-Pesa escrow works, how sellers are approved, and how disputes are handled.',
    h1: 'About eHub Market',
    intro:
      'eHub Market is operated by Victor Ochieng under AEGIS Labs in Nairobi, Kenya. See how M-Pesa escrow works, how sellers are approved, and how disputes are handled.',
    index: true,
  },
  '/friday-drops': {
    title: 'Friday Drops | Discounted eFootball Accounts | eHub Market',
    description:
      'Weekly Friday Drops on eHub Market: discounted eFootball accounts from approved sellers in Kenya, available every Friday from 12:00 AM EAT.',
    h1: 'Friday Drops',
    intro:
      'Weekly Friday Drops on eHub Market: discounted eFootball accounts from approved sellers in Kenya, available every Friday from 12:00 AM EAT.',
    index: true,
  },
  '404': {
    title: 'Page Not Found | eHub Market',
    description: 'The page you requested could not be found on eHub Market. Browse eFootball accounts or return to the homepage.',
    h1: 'Page Not Found',
    intro:
      'The page you requested does not exist or may have moved. Browse eFootball accounts from approved sellers or head back to the homepage.',
    index: false,
    path: '/404',
  },
};

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const canonicalFor = (routePath) =>
  routePath === '/' ? `${SITE_URL}/` : `${SITE_URL}${routePath}`;

function setMeta(html, attr, key, content) {
  const pattern = new RegExp(`<meta\\s+${attr}="${escapeRegExp(key)}"\\s+content="[^"]*"\\s*/?>`);
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function setCanonical(html, href) {
  const pattern = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/;
  const tag = `<link rel="canonical" href="${escapeHtml(href)}" />`;
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function setTitle(html, title) {
  return html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
}

function stripBlock(html, name) {
  const pattern = new RegExp(`<!-- ${name}:start -->[\\s\\S]*?<!-- ${name}:end -->`, 'g');
  return html.replace(pattern, '');
}

function renderRoute(baseHtml, routePath, meta) {
  const pagePath = meta.path || routePath;
  const canonicalUrl = canonicalFor(pagePath);
  const h1 = escapeHtml(meta.h1);
  const intro = escapeHtml(meta.intro);
  const title = escapeHtml(meta.title);

  let html = baseHtml;
  html = setTitle(html, meta.title);
  html = setMeta(html, 'name', 'title', meta.title);
  html = setMeta(html, 'name', 'description', meta.description);
  html = setMeta(html, 'property', 'og:title', meta.title);
  html = setMeta(html, 'property', 'og:description', meta.description);
  html = setMeta(html, 'property', 'og:url', canonicalUrl);
  html = setMeta(html, 'name', 'twitter:title', meta.title);
  html = setMeta(html, 'name', 'twitter:description', meta.description);
  html = setMeta(html, 'name', 'robots', meta.index === false ? 'noindex, nofollow' : 'index, follow');
  html = setCanonical(html, canonicalUrl);

  const prerenderBlock = `<!-- seo-prerender:start -->
    <div id="seo-prerender" style="max-width: 960px; margin: 0 auto; padding: 32px 20px; font-family: Inter, Arial, Helvetica, sans-serif; color: #FFFFFF; background: linear-gradient(135deg, #001E7A 0%, #003BFF 100%); border-radius: 0 0 24px 24px;">
      <p style="margin: 0 0 10px; font-size: 12px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: #FFF100;">eHub Market</p>
      <h1 style="margin: 0 0 12px; font-size: 32px; line-height: 1.15; font-weight: 800; color: #FFFFFF;">${h1}</h1>
      <p style="margin: 0 0 18px; font-size: 16px; line-height: 1.6; color: rgba(255,255,255,0.9); max-width: 760px;">${intro}</p>
      <p style="margin: 0; font-size: 14px;"><a href="/browse" style="color: #FFF100; font-weight: 700;">Browse accounts</a> <span style="color: rgba(255,255,255,0.5);"> &middot; </span> <a href="/how-it-works" style="color: #FFF100; font-weight: 700;">How It Works</a> <span style="color: rgba(255,255,255,0.5);"> &middot; </span> <a href="/about" style="color: #FFF100; font-weight: 700;">About eHub Market</a></p>
    </div>
    <!-- seo-prerender:end -->`;

  const linkHtml = PUBLIC_LINKS.map(
    ([href, label]) =>
      `<p style="font-size: 14px; margin: 0 0 8px;"><a href="${href}" style="color: #003BFF; font-weight: 700;">${escapeHtml(label)}</a></p>`
  ).join('\n        ');

  const noscriptBlock = `<!-- seo-noscript:start -->
    <noscript>
      <main style="max-width: 760px; margin: 0 auto; padding: 32px 20px; font-family: Arial, Helvetica, sans-serif; color: #001450; line-height: 1.6;">
        <h1 style="font-size: 30px; line-height: 1.2; margin: 0 0 12px;">${h1}</h1>
        <p style="font-size: 16px; margin: 0 0 18px;">${intro}</p>
        ${linkHtml}
      </main>
    </noscript>
    <!-- seo-noscript:end -->`;

  // Replace whatever fallback blocks are present (after stripping) with this
  // route's blocks, inserted right before the module entry script.
  html = stripBlock(html, 'seo-prerender');
  html = stripBlock(html, 'seo-noscript');
  const anchor = '    <script type="module"';
  if (html.includes(anchor)) {
    html = html.replace(anchor, `    ${prerenderBlock}\n    ${noscriptBlock}\n${anchor}`);
  } else {
    html = html.replace('</body>', `    ${prerenderBlock}\n    ${noscriptBlock}\n  </body>`);
  }
  return html;
}

function writeRoute(routePath, meta) {
  const outFile =
    routePath === '/'
      ? path.join(distDir, 'index.html')
      : routePath === '404'
        ? path.join(distDir, '404.html')
        : path.join(distDir, routePath.replace(/^\//, ''), 'index.html');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, meta.__html, 'utf8');
}

function run() {
  const indexFile = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexFile)) {
    throw new Error('dist/index.html not found. Run vite build first.');
  }
  const baseHtml = fs.readFileSync(indexFile, 'utf8');
  for (const [routePath, meta] of Object.entries(ROUTES)) {
    const html = renderRoute(baseHtml, routePath, meta);
    writeRoute(routePath, { ...meta, __html: html });
    console.log(`[prerender] ${routePath === '404' ? '/404.html' : routePath} -> ${meta.title}`);
  }
}

run();
