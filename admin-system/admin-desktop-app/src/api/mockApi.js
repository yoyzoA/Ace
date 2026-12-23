// In-memory sample data, used only when VITE_ADMIN_MOCK=true (previews and
// screenshots). Nothing here touches the real database.
import sample from './mockData.json';

const clone = (value) => JSON.parse(JSON.stringify(value));
const wait = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));

let products = clone(sample.products);
let orders = clone(sample.orders);

export const getProducts = async () => {
  await wait();
  return clone(products);
};

export const createProduct = async (payload) => {
  await wait();
  const product = {
    _id: Math.random().toString(16).slice(2).padEnd(24, '0'),
    reserved: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...payload
  };
  products = [product, ...products];
  return clone(product);
};

export const updateProduct = async (id, changes) => {
  await wait(150);
  products = products.map((p) => (p._id === id ? { ...p, ...changes, updatedAt: new Date().toISOString() } : p));
  return clone(products.find((p) => p._id === id));
};

export const deleteProduct = async (id) => {
  await wait();
  products = products.filter((p) => p._id !== id);
  return { message: 'Product deleted.' };
};

export const bulk = async (ids, action, set = {}) => {
  await wait();
  const pick = new Set(ids);
  if (action === 'delete') {
    products = products.filter((p) => !pick.has(p._id));
  } else {
    products = products.map((p) => (pick.has(p._id) ? { ...p, ...set } : p));
  }
  return { matched: ids.length, modified: ids.length };
};

export const getOrders = () => clone(orders);

export const updateOrderStatus = async (id, status) => {
  await wait();
  orders = orders.map((o) =>
    o._id === id ? { ...o, status, completedAt: status === 'Completed' ? new Date().toISOString() : null } : o
  );
  return { ...clone(orders.find((o) => o._id === id)), emailStatus: { sent: false, reason: 'not-set-up' } };
};

export const setOrderReady = async (id, ready) => {
  await wait();
  orders = orders.map((o) => (o._id === id ? { ...o, readyAt: ready ? new Date().toISOString() : null } : o));
  return { ...clone(orders.find((o) => o._id === id)), emailStatus: { sent: false, reason: 'not-set-up' } };
};

const dayKey = (date) => new Date(date).toISOString().slice(0, 10);

export const getSummary = async () => {
  await wait();
  const completed = orders.filter((o) => o.status === 'Completed');
  const days = (n) => {
    const out = [];
    for (let i = n - 1; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = dayKey(d);
      out.push({
        date: key,
        revenue: completed.filter((o) => dayKey(o.completedAt) === key).reduce((s, o) => s + o.total, 0)
      });
    }
    return out;
  };
  const last30 = days(30);
  const totalRevenue = completed.reduce((s, o) => s + o.total, 0);
  const tally = new Map();
  completed.forEach((o) =>
    o.items.forEach((item) => {
      const row = tally.get(item.productId) || { _id: item.productId, name: item.name, image: item.image, quantity: 0, revenue: 0 };
      row.quantity += item.quantity;
      row.revenue += item.price * item.quantity;
      tally.set(item.productId, row);
    })
  );
  const shown = products.filter((p) => p.published !== false);
  const available = (p) => (p.stock || 0) - (p.reserved || 0);
  return {
    totalOrders: orders.length,
    pendingOrders: orders.filter((o) => o.status === 'Pending').length,
    completedOrders: completed.length,
    cancelledOrders: orders.filter((o) => o.status === 'Cancelled').length,
    totalRevenue,
    revenueLast30: last30.reduce((s, d) => s + d.revenue, 0),
    averageOrderValue: completed.length ? totalRevenue / completed.length : 0,
    pendingValue: orders.filter((o) => o.status === 'Pending').reduce((s, o) => s + o.total, 0),
    revenueByDay: { last7: last30.slice(-7), last30 },
    topProducts: [...tally.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 6),
    catalog: {
      total: products.length,
      shown: shown.length,
      hidden: products.length - shown.length,
      featured: shown.filter((p) => p.featured).length,
      noPhoto: shown.filter((p) => !(p.images || []).length).length,
      outOfStock: shown.filter((p) => available(p) <= 0).length,
      lowStock: shown
        .filter((p) => available(p) >= 1 && available(p) <= 2)
        .slice(0, 8)
        .map((p) => ({ _id: p._id, name: p.name, images: (p.images || []).slice(0, 1), available: available(p), price: p.price, category: p.category }))
    }
  };
};

export const categoryUsage = async () => {
  const rows = new Map();
  products.forEach((p) => {
    const row = rows.get(p.category) || { name: p.category, products: 0, shown: 0, listed: true };
    row.products += 1;
    if (p.published !== false) row.shown += 1;
    rows.set(p.category, row);
  });
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
};

export const mergeCategory = async (from, to) => {
  let moved = 0;
  products = products.map((p) => {
    if (p.category !== from) return p;
    moved += 1;
    return { ...p, category: to };
  });
  return { moved, from, to };
};

/* ---------- Sample website traffic for the Traffic page preview ---------- */

const RANGE_DAYS = { today: 1, '7d': 7, '30d': 30, '90d': 90 };
const SAMPLE_PAGES = [
  ['/', 'Home', 0.34],
  ['/products', 'Shop (all products)', 0.21],
  ['/christmas', 'Christmas gifts', 0.08],
  ['/second-hand', 'Second-hand', 0.05],
  ['/promotions', 'Promotions', 0.04],
  ['/cart', 'Cart', 0.035],
  ['/checkout', 'Checkout', 0.015],
  ['/contact', 'Contact', 0.012],
  ['/about', 'About', 0.008],
  ['/order-success', 'Order placed', 0.004]
];
const SAMPLE_SOURCES = [
  ['Direct', 0.41],
  ['Google', 0.27],
  ['Instagram', 0.14],
  ['Facebook', 0.07],
  ['WhatsApp', 0.05],
  ['TikTok', 0.04],
  ['Other sites', 0.02]
];

// A steady made-up pattern (busier at weekends), so the preview looks the same every time.
const sampleVisitsOn = (date) => {
  const d = new Date(date);
  const weekend = d.getDay() === 0 || d.getDay() === 6 ? 1.35 : 1;
  return Math.round((48 + 14 * Math.sin(d.getDate() / 2.3)) * weekend);
};

export const getTraffic = async (range = '30d') => {
  await wait();
  const count = RANGE_DAYS[range] || 30;
  const dates = (offset) =>
    Array.from({ length: count }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (count - 1 - i) - offset);
      return dayKey(d);
    });
  const days = dates(0);
  const previousDays = dates(count);
  const completed = orders.filter((o) => o.status === 'Completed');
  const byDay = days.map((date) => {
    const visits = sampleVisitsOn(date);
    return {
      date,
      visits,
      views: Math.round(visits * 3.1),
      orders: orders.filter((o) => dayKey(o.createdAt) === date).length,
      revenue: completed.filter((o) => dayKey(o.completedAt) === date).reduce((s, o) => s + o.total, 0)
    };
  });
  const total = (rows, key) => rows.reduce((s, r) => s + r[key], 0);
  const visits = total(byDay, 'visits');
  const views = total(byDay, 'views');
  const placed = total(byDay, 'orders');
  const previousVisits = previousDays.reduce((s, d) => s + Math.round(sampleVisitsOn(d) * 0.9), 0);
  const previousOrders = Math.max(0, placed - 1);
  const shown = products.filter((p) => p.published !== false).slice(0, 8);
  const productViews = Math.round(views * 0.22);

  return {
    range: RANGE_DAYS[range] ? range : '30d',
    from: days[0],
    to: days[days.length - 1],
    countingSince: previousDays[0],
    totals: {
      visits,
      views,
      pagesPerVisit: visits ? views / visits : 0,
      orders: placed,
      cancelled: orders.filter((o) => o.status === 'Cancelled').length,
      conversion: visits ? placed / visits : 0,
      revenue: total(byDay, 'revenue'),
      delivered: completed.length
    },
    previous: {
      from: previousDays[0],
      to: previousDays[previousDays.length - 1],
      visits: previousVisits,
      views: Math.round(previousVisits * 2.9),
      orders: previousOrders,
      conversion: previousVisits ? previousOrders / previousVisits : 0,
      revenue: Math.round(total(byDay, 'revenue') * 0.8)
    },
    byDay,
    pages: SAMPLE_PAGES.map(([path, label, share]) => ({ path, label, views: Math.round(views * share) })),
    products: shown.map((p, i) => ({
      _id: p._id,
      name: p.name,
      image: (p.images || [])[0] || '',
      views: Math.round(productViews / (i + 2.2)),
      sold: Math.max(0, 3 - i)
    })),
    sources: SAMPLE_SOURCES.map(([key, share]) => ({ key, count: Math.round(visits * share) })),
    devices: [
      { key: 'Phone', count: Math.round(visits * 0.78) },
      { key: 'Computer', count: Math.round(visits * 0.18) },
      { key: 'Tablet', count: Math.round(visits * 0.04) }
    ],
    steps: {
      visits,
      productViews,
      cart: Math.round(views * 0.035),
      checkout: Math.round(views * 0.015),
      orderPlaced: Math.round(views * 0.004),
      orders: placed
    }
  };
};

/* ---------- Sample ACE points for the Customers & points page preview ---------- */

const POINTS_RULES = { pointsPerDollar: 1, pointsPerDollarOff: 100, minToSpend: 500, expiryMonths: 12 };
const pointsKey = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  return digits.startsWith('961') ? `961${digits.slice(3).replace(/^0+/, '')}` : `961${digits.replace(/^0+/, '')}`;
};
const inMonths = (date, months) => {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
};
let pointsAccounts = null;
let pointsEntries = [];
const ensurePoints = () => {
  if (pointsAccounts) return;
  pointsAccounts = new Map();
  orders
    .filter((o) => o.status === 'Completed')
    .forEach((o) => {
      const phone = pointsKey(o.customer?.phone);
      const earned = Math.floor(o.subtotal || 0);
      const account = pointsAccounts.get(phone) || { phone, displayPhone: o.customer?.phone, name: o.customer?.name, balance: 0, held: 0, lastEarnedAt: null };
      account.balance += earned;
      account.lastEarnedAt = o.completedAt || o.createdAt;
      pointsAccounts.set(phone, account);
      pointsEntries.push({ phone, kind: 'past-order', points: earned, orderId: o._id, createdAt: o.completedAt || o.createdAt });
    });
};
const describePoints = (a) => {
  const free = Math.max(a.balance - a.held, 0);
  return { ...a, free, worth: free / 100, expiresAt: a.lastEarnedAt ? inMonths(a.lastEarnedAt, 12) : null };
};

export const getPointsAccounts = async (search = '') => {
  await wait();
  ensurePoints();
  const q = String(search).trim().toLowerCase();
  const list = [...pointsAccounts.values()]
    .filter((a) => !q || a.phone.includes(q.replace(/\D/g, '') || '~') || (a.name || '').toLowerCase().includes(q))
    .sort((a, b) => b.balance - a.balance);
  return {
    rules: POINTS_RULES,
    customers: pointsAccounts.size,
    pointsOut: [...pointsAccounts.values()].reduce((s, a) => s + a.balance, 0),
    pastOrdersToCount: 0,
    accounts: list.map(describePoints)
  };
};

export const getPointsAccount = async (phone) => {
  await wait(150);
  ensurePoints();
  const key = pointsKey(phone);
  const account = pointsAccounts.get(key) || { phone: key, displayPhone: phone, name: '', balance: 0, held: 0, lastEarnedAt: null };
  return {
    rules: POINTS_RULES,
    account: describePoints(account),
    entries: pointsEntries.filter((e) => e.phone === key).slice().reverse()
  };
};

export const adjustPoints = async (phone, points, note) => {
  await wait();
  ensurePoints();
  const key = pointsKey(phone);
  const account = pointsAccounts.get(key) || { phone: key, displayPhone: phone, name: '', balance: 0, held: 0, lastEarnedAt: null };
  account.balance = Math.max(account.balance + Number(points), 0);
  if (points > 0) account.lastEarnedAt = new Date().toISOString();
  pointsAccounts.set(key, account);
  pointsEntries.push({ phone: key, kind: 'adjust', points: Number(points), note, createdAt: new Date().toISOString() });
  return getPointsAccount(phone);
};

export const countPastOrders = async () => {
  await wait();
  ensurePoints();
  return { counted: 0, points: 0 };
};

export const getOrderPoints = async (id) => {
  await wait(150);
  ensurePoints();
  const order = orders.find((o) => o._id === id);
  const account = pointsAccounts.get(pointsKey(order?.customer?.phone));
  const free = account ? Math.max(account.balance - account.held, 0) : 0;
  const points = order?.pointsUsed > 0 ? order.pointsUsed : free >= 500 ? Math.min(Math.floor(free / 100), Math.floor(order?.subtotal || 0)) * 100 : 0;
  return {
    phone: pointsKey(order?.customer?.phone),
    account: account ? describePoints(account) : null,
    requested: Boolean(order?.pointsRequested),
    used: order?.pointsUsed || 0,
    discount: order?.pointsDiscount || 0,
    canUse: order?.status === 'Pending' && !(order?.pointsUsed > 0) && points > 0,
    pointsToUse: points,
    discountToUse: points / 100,
    minToSpend: 500
  };
};

export const setOrderPoints = async (id, use) => {
  const option = await getOrderPoints(id);
  orders = orders.map((o) => {
    if (o._id !== id) return o;
    const points = use ? option.pointsToUse : 0;
    const discount = points / 100;
    return { ...o, pointsUsed: points, pointsDiscount: discount, total: o.subtotal - discount + (o.deliveryFee || 0) };
  });
  return clone(orders.find((o) => o._id === id));
};

export const freeStuckPoints = async (phone) => {
  await wait();
  ensurePoints();
  const key = pointsKey(phone);
  const account = pointsAccounts.get(key);
  const inUse = orders
    .filter((o) => o.status === 'Pending' && o.pointsUsed > 0 && pointsKey(o.customer?.phone) === key)
    .reduce((s, o) => s + o.pointsUsed, 0);
  const freed = account ? Math.max(account.held - inUse, 0) : 0;
  if (account) account.held = Math.min(account.held, inUse);
  return { freed, ...(await getPointsAccount(phone)) };
};
