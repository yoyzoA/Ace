// The numbers on the phone app's "Sales & visits" screen.
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const SiteVisit = require('../models/SiteVisit');
const { SHOP_TIME_ZONE } = require('../utils/visits');
const { rangeDays } = require('./days');

const AVAILABLE = { $subtract: [{ $ifNull: ['$stock', 0] }, { $ifNull: ['$reserved', 0] }] };
const byCountDesc = (a, b) => b.count - a.count;

const perDay = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: SHOP_TIME_ZONE } });

const salesStats = async (start, end) => {
  const [delivered, placed, pending] = await Promise.all([
    Order.aggregate([
      { $match: { status: 'Completed', completedAt: { $gte: start, $lt: end } } },
      { $group: { _id: perDay('$completedAt'), revenue: { $sum: '$total' }, count: { $sum: 1 } } }
    ]),
    Order.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end } } },
      {
        $group: {
          _id: perDay('$createdAt'),
          count: { $sum: 1 },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } }
        }
      }
    ]),
    Order.aggregate([{ $match: { status: 'Pending' } }, { $group: { _id: null, count: { $sum: 1 }, value: { $sum: '$total' } } }])
  ]);
  return { delivered, placed, pending: pending[0] || { count: 0, value: 0 } };
};

const topProducts = (start, end) =>
  Order.aggregate([
    { $match: { status: 'Completed', completedAt: { $gte: start, $lt: end } } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.productId',
        name: { $last: '$items.name' },
        quantity: { $sum: '$items.quantity' },
        revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } }
      }
    },
    { $sort: { quantity: -1, revenue: -1 } },
    { $limit: 5 },
    { $project: { _id: 0, name: 1, quantity: 1, revenue: 1 } }
  ]);

const lowStock = () =>
  Product.aggregate([
    { $match: { published: { $ne: false } } },
    { $addFields: { available: AVAILABLE } },
    { $match: { available: { $gte: 1, $lte: 2 } } },
    { $sort: { available: 1, price: -1 } },
    { $limit: 8 },
    { $project: { name: 1, available: 1 } }
  ]);

const PRODUCT_PATH = /^\/products\/([a-f0-9]{24})$/;

const trafficStats = async (days) => {
  const rows = await SiteVisit.find({ day: { $in: days } }).lean();
  const totals = { views: 0, visits: 0 };
  const byDay = new Map(days.map((d) => [d, { visits: 0, views: 0 }]));
  const groups = { path: new Map(), source: new Map(), device: new Map() };

  rows.forEach(({ day, kind, key, count }) => {
    if (kind === 'total' && (key === 'views' || key === 'visits')) {
      totals[key] += count;
      if (byDay.has(day)) byDay.get(day)[key] += count;
    } else if (groups[kind]) {
      groups[kind].set(key, (groups[kind].get(key) || 0) + count);
    }
  });

  const list = (map, limit) =>
    [...map.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort(byCountDesc)
      .slice(0, limit);

  const pages = list(groups.path, 8).map(({ key, count }) => ({ path: key, views: count }));
  const productIds = pages.map((p) => PRODUCT_PATH.exec(p.path)?.[1]).filter(Boolean);
  if (productIds.length) {
    const products = await Product.find({ _id: { $in: productIds.map((id) => new mongoose.Types.ObjectId(id)) } }, { name: 1 }).lean();
    const names = new Map(products.map((p) => [String(p._id), p.name]));
    pages.forEach((page) => {
      const id = PRODUCT_PATH.exec(page.path)?.[1];
      if (id && names.has(id)) page.name = names.get(id);
    });
  }

  return {
    ...totals,
    byDay,
    pages,
    sources: list(groups.source, 8),
    devices: list(groups.device, 3)
  };
};

const buildStats = async (range, now = new Date()) => {
  const { days, start, end } = rangeDays(range, now);
  const [sales, top, low, traffic] = await Promise.all([salesStats(start, end), topProducts(start, end), lowStock(), trafficStats(days)]);

  const deliveredByDay = new Map(sales.delivered.map((r) => [r._id, r]));
  const placedByDay = new Map(sales.placed.map((r) => [r._id, r]));
  const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] || 0), 0);
  const revenue = sum(sales.delivered, 'revenue');
  const deliveredCount = sum(sales.delivered, 'count');

  return {
    range: Object.prototype.hasOwnProperty.call({ today: 1, '7d': 1, '30d': 1 }, range) ? range : '7d',
    from: days[0],
    to: days[days.length - 1],
    sales: {
      revenue,
      delivered: deliveredCount,
      averageOrderValue: deliveredCount ? revenue / deliveredCount : 0
    },
    orders: {
      placed: sum(sales.placed, 'count'),
      cancelled: sum(sales.placed, 'cancelled'),
      pending: sales.pending.count,
      pendingValue: sales.pending.value
    },
    byDay: days.map((date) => ({
      date,
      revenue: deliveredByDay.get(date)?.revenue || 0,
      orders: placedByDay.get(date)?.count || 0,
      visits: traffic.byDay.get(date)?.visits || 0,
      views: traffic.byDay.get(date)?.views || 0
    })),
    topProducts: top,
    lowStock: low,
    traffic: {
      visits: traffic.visits,
      views: traffic.views,
      pages: traffic.pages,
      sources: traffic.sources,
      devices: traffic.devices
    }
  };
};

module.exports = { buildStats };
