// Helpers for the site's own visit counter. No cookies and no personal data:
// we only count page views per day, which page, where visits came from and the kind of device.

// Days are counted in the shop's time zone, so "today" matches the clock in Batroun.
const SHOP_TIME_ZONE = 'Asia/Beirut';

const shopDay = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: SHOP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);

// The pages that exist on the site (see frontend/src/App.jsx). Anything else counts as "/other",
// so a script can't fill the database with made-up addresses.
const STATIC_PATHS = new Set([
  '/',
  '/products',
  '/cart',
  '/checkout',
  '/christmas',
  '/second-hand',
  '/promotions',
  '/about',
  '/faq',
  '/contact',
  '/privacy-policy'
]);

const normalizePath = (value) => {
  let path = String(value || '').trim();
  if (!path.startsWith('/') || path.length > 200) return '/other';
  path = path.split(/[?#]/)[0];
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (STATIC_PATHS.has(path)) return path;
  if (/^\/products\/[a-f0-9]{24}$/i.test(path)) return path.toLowerCase();
  if (path.startsWith('/order-success/')) return '/order-success';
  return '/other';
};

const SOURCES = [
  [/(^|\.)google\./, 'Google'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)(chatgpt\.com|openai\.com|claude\.ai|perplexity\.ai)$/, 'AI assistants']
];

// Where a visit came from, from the address of the page that linked here.
const sourceFromReferrer = (referrer) => {
  if (!referrer) return 'Direct';
  let host;
  try {
    host = new URL(String(referrer)).hostname.toLowerCase();
  } catch {
    return 'Direct';
  }
  if (!host || host.endsWith('acecomputerslb.com')) return 'Direct';
  const match = SOURCES.find(([pattern]) => pattern.test(host));
  return match ? match[1] : 'Other sites';
};

const deviceFromUserAgent = (userAgent = '') => {
  const ua = String(userAgent);
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'Tablet';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'Phone';
  return 'Computer';
};

// Search engines, link previews and our own prerender step (headless Chrome) aren't visitors.
const isBot = (userAgent = '') =>
  !userAgent ||
  /bot|crawl|spider|slurp|headless|prerender|lighthouse|preview|facebookexternalhit|whatsapp|curl|wget|python|node-fetch|axios/i.test(
    String(userAgent)
  );

module.exports = {
  SHOP_TIME_ZONE,
  shopDay,
  normalizePath,
  sourceFromReferrer,
  deviceFromUserAgent,
  isBot
};
