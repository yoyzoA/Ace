// The numbers on ACE Admin's Traffic page: website visits from the store's own visit counter
// (the `sitevisits` collection, written by the store server), next to orders and sales for the
// same days. Read-only: nothing here changes the database.
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const SiteVisit = require('../models/SiteVisit');
const { SHOP_TIME_ZONE, rangeDays } = require('../lib/shopDays');

const PRODUCT_PATH = /^\/products\/([a-f0-9]{24})$/;

// Friendly names for the site's pages (see ecommerce-store/frontend/src/App.jsx).
const PAGE_LABELS = {
  '/': 'Home',
  '/products': 'Shop (all products)',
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
  '/other': 'Other addresses'
};

const pageLabel = (path) => PAGE_LABELS[path] || (PRODUCT_PATH.test(path) ? 'Product page' : path);

const byCountDesc = (a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key));
const ratio = (part, whole) => (whole ? part / whole : 0);

/*
  Turns raw counter rows into totals per day, per page, per source and per device.
  Pure (no database), so it is easy to test. `days` is the list of days in the range.
*/
const summarizeVisits = (rows, days) => {
  const inRange = new Set(days);
  const byDay = new Map(days.map((d) => [d, { visits: 0, views: 0 }]));
  const totals = { visits: 0, views: 0 };
  const groups = { path: new Map(), source: new Map(), device: new Map() };

  rows.forEach(({ day, kind, key, count }) => {
    if (!inRange.has(day)) return;
    const n = Number(count) || 0;
    if (kind === 'total') {
      if (key !== 'views' && key !== 'visits') return;
      totals[key] += n;
      byDay.get(day)[key] += n;
    } else if (groups[kind]) {
      groups[kind].set(key, (groups[kind].get(key) || 0) + n);
    }
  });

  const list = (map) => [...map.entries()].map(([key, count]) => ({ key, count })).sort(byCountDesc);
  const paths = list(groups.path);
  const productViews = paths.filter((p) => PRODUCT_PATH.test(p.key)).reduce((s, p) => s + p.count, 0);
  const pathCount = (key) => groups.path.get(key) || 0;

  return {
    ...totals,
    byDay,
    paths,
    sources: list(groups.source),
    devices: list(groups.device),
    steps: {
      productViews,
      cart: pathCount('/cart'),
      checkout: pathCount('/checkout'),
      orderPlaced: pathCount('/order-success')
    }
  };
};

const perDay = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: SHOP_TIME_ZONE } });

const ordersPerDay = (start, end) =>
  Order.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: perDay('$createdAt'),
        placed: { $sum: 1 },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } }
      }
    }
  ]);

const salesPerDay = (start, end) =>
  Order.aggregate([
    { $match: { status: 'Completed', completedAt: { $gte: start, $lt: end } } },
    { $group: { _id: perDay('$completedAt'), revenue: { $sum: '$total' }, delivered: { $sum: 1 } } }
  ]);

const unitsSold = (start, end, ids) =>
  ids.length
    ? Order.aggregate([
        { $match: { status: 'Completed', completedAt: { $gte: start, $lt: end } } },
        { $unwind: '$items' },
        { $match: { 'items.productId': { $in: ids } } },
        { $group: { _id: '$items.productId', quantity: { $sum: '$items.quantity' } } }
      ])
    : [];

const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] || 0), 0);

const buildTraffic = async (rangeKey, now = new Date()) => {
  const { range, days, start, end, previousDays, previousStart } = rangeDays(rangeKey, now);

  const [visitRows, previousRows, firstRow, orders, sales, previousOrders, previousSales] = await Promise.all([
    SiteVisit.find({ day: { $in: days } }, { _id: 0, day: 1, kind: 1, key: 1, count: 1 }).lean(),
    SiteVisit.find({ day: { $in: previousDays }, kind: 'total' }, { _id: 0, day: 1, kind: 1, key: 1, count: 1 }).lean(),
    SiteVisit.findOne({ kind: 'total', key: 'views' }, { _id: 0, day: 1 }).sort({ day: 1 }).lean(),
    ordersPerDay(start, end),
    salesPerDay(start, end),
    ordersPerDay(previousStart, start),
    salesPerDay(previousStart, start)
  ]);

  const visits = summarizeVisits(visitRows, days);
  const previousVisits = summarizeVisits(previousRows, previousDays);

  // Most viewed products, with their names, photos and units delivered in the same days.
  const topProductPaths = visits.paths.filter((p) => PRODUCT_PATH.test(p.key)).slice(0, 10);
  const ids = topProductPaths.map((p) => new mongoose.Types.ObjectId(PRODUCT_PATH.exec(p.key)[1]));
  const [products, sold] = await Promise.all([
    ids.length ? Product.find({ _id: { $in: ids } }, { name: 1, images: { $slice: 1 }, price: 1, salePrice: 1 }).lean() : [],
    unitsSold(start, end, ids)
  ]);
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const soldById = new Map(sold.map((r) => [String(r._id), r.quantity]));

  const ordersByDay = new Map(orders.map((r) => [r._id, r]));
  const salesByDay = new Map(sales.map((r) => [r._id, r]));
  const placed = sum(orders, 'placed');
  const revenue = sum(sales, 'revenue');
  const previousPlaced = sum(previousOrders, 'placed');

  return {
    range,
    from: days[0],
    to: days[days.length - 1],
    // The first day the visit counter recorded anything. Null until the first website visit.
    countingSince: firstRow?.day || null,
    totals: {
      visits: visits.visits,
      views: visits.views,
      pagesPerVisit: ratio(visits.views, visits.visits),
      orders: placed,
      cancelled: sum(orders, 'cancelled'),
      conversion: ratio(placed, visits.visits),
      revenue,
      delivered: sum(sales, 'delivered')
    },
    previous: {
      from: previousDays[0],
      to: previousDays[previousDays.length - 1],
      visits: previousVisits.visits,
      views: previousVisits.views,
      orders: previousPlaced,
      conversion: ratio(previousPlaced, previousVisits.visits),
      revenue: sum(previousSales, 'revenue')
    },
    byDay: days.map((date) => ({
      date,
      visits: visits.byDay.get(date)?.visits || 0,
      views: visits.byDay.get(date)?.views || 0,
      orders: ordersByDay.get(date)?.placed || 0,
      revenue: salesByDay.get(date)?.revenue || 0
    })),
    pages: visits.paths
      .filter((p) => !PRODUCT_PATH.test(p.key))
      .slice(0, 12)
      .map(({ key, count }) => ({ path: key, label: pageLabel(key), views: count })),
    products: topProductPaths.map(({ key, count }) => {
      const id = PRODUCT_PATH.exec(key)[1];
      const product = productById.get(id);
      return {
        _id: id,
        name: product?.name || 'Deleted product',
        image: product?.images?.[0] || '',
        views: count,
        sold: soldById.get(id) || 0
      };
    }),
    sources: visits.sources.slice(0, 10),
    devices: visits.devices.slice(0, 3),
    steps: { visits: visits.visits, ...visits.steps, orders: placed }
  };
};

module.exports = { buildTraffic, summarizeVisits, pageLabel, PAGE_LABELS };
