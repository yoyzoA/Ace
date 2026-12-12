const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const moneyShort = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const formatMoney = (value, { short = false } = {}) => (short ? moneyShort : money).format(Number(value || 0));

export const formatNumber = (value) => new Intl.NumberFormat('en-US').format(Number(value || 0));

export const formatDate = (value, withTime = true) => {
  if (!value) return '—';
  const date = new Date(value);
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
  });
};

// "3 h ago", "yesterday", "12 Nov"
export const timeAgo = (value) => {
  if (!value) return '—';
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 172800) return 'yesterday';
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} days ago`;
  return formatDate(value, false);
};

// "2026-12-12" -> "Sat 12"
export const shortDay = (isoDay) => {
  const date = new Date(`${isoDay}T12:00:00`);
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
};

export const orderNumber = (order) => `#${String(order?._id || order?.id || '').slice(-6).toUpperCase()}`;

export const itemCount = (order) => (order?.items || []).reduce((sum, item) => sum + (item.quantity || 0), 0);

export const paymentLabel = (order) => (order?.paymentMethod === 'WHISH' ? 'Whish' : 'Cash');

export const phoneDigits = (value) => String(value || '').replace(/[^\d]/g, '');

// Lebanese numbers are often saved without the country code.
export const whatsappNumber = (phone) => {
  const digits = phoneDigits(phone);
  if (!digits) return '';
  if (digits.startsWith('961')) return digits;
  return `961${digits.replace(/^0/, '')}`;
};

// Friendly names for the website's pages in the traffic lists.
const PAGE_NAMES = {
  '/': 'Home page',
  '/products': 'All products',
  '/cart': 'Cart',
  '/checkout': 'Checkout',
  '/order-success': 'Order placed',
  '/christmas': 'Christmas gifts',
  '/second-hand': 'Second-hand',
  '/promotions': 'Promotions',
  '/about': 'About',
  '/faq': 'FAQ',
  '/contact': 'Contact',
  '/privacy-policy': 'Privacy policy',
  '/other': 'Other pages'
};

export const pageName = (page) => page?.name || PAGE_NAMES[page?.path] || page?.path || '';
