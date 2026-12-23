// Tests for the Traffic page numbers. No database: the models' read calls are replaced with
// small in-memory versions, and the real route runs on a local port.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const SiteVisit = require('../models/SiteVisit');
const { rangeDays, shopDay, dayStart } = require('../lib/shopDays');
const { summarizeVisits, pageLabel } = require('../services/traffic');

const PRODUCT_A = 'a'.repeat(24);
const PRODUCT_B = 'b'.repeat(24);

test('ranges are whole Beirut days ending today, with the same span before them', () => {
  // 23:30 UTC on 21 Dec is already 22 Dec in Beirut (UTC+2).
  const now = new Date('2026-12-21T23:30:00Z');
  assert.equal(shopDay(now), '2026-12-22');

  const week = rangeDays('7d', now);
  assert.equal(week.range, '7d');
  assert.deepEqual(week.days, ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
  assert.equal(week.start.toISOString(), '2026-12-15T22:00:00.000Z');
  assert.equal(week.end.toISOString(), '2026-12-22T22:00:00.000Z');
  assert.deepEqual(week.previousDays, ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
  assert.equal(week.previousStart.toISOString(), '2026-12-08T22:00:00.000Z');

  assert.deepEqual(rangeDays('today', now).days, ['2026-12-22']);
  assert.equal(rangeDays('90d', now).days.length, 90);
  // Anything unknown falls back to 30 days.
  assert.equal(rangeDays('forever', now).range, '30d');
  assert.equal(rangeDays(undefined, now).days.length, 30);
});

test('summer time: a Beirut day in July starts at 21:00 UTC', () => {
  assert.equal(dayStart('2026-07-10').toISOString(), '2026-07-09T21:00:00.000Z');
});

test('counter rows add up per day, page, source and device, and ignore days outside the range', () => {
  const days = ['2026-12-21', '2026-12-22'];
  const rows = [
    { day: '2026-12-21', kind: 'total', key: 'visits', count: 10 },
    { day: '2026-12-21', kind: 'total', key: 'views', count: 30 },
    { day: '2026-12-22', kind: 'total', key: 'visits', count: 5 },
    { day: '2026-12-22', kind: 'total', key: 'views', count: 12 },
    { day: '2026-12-21', kind: 'path', key: '/', count: 9 },
    { day: '2026-12-22', kind: 'path', key: '/', count: 4 },
    { day: '2026-12-22', kind: 'path', key: '/cart', count: 3 },
    { day: '2026-12-22', kind: 'path', key: '/checkout', count: 2 },
    { day: '2026-12-22', kind: 'path', key: '/order-success', count: 1 },
    { day: '2026-12-21', kind: 'path', key: `/products/${PRODUCT_A}`, count: 7 },
    { day: '2026-12-22', kind: 'path', key: `/products/${PRODUCT_B}`, count: 2 },
    { day: '2026-12-21', kind: 'source', key: 'Google', count: 6 },
    { day: '2026-12-22', kind: 'source', key: 'Instagram', count: 3 },
    { day: '2026-12-22', kind: 'source', key: 'Google', count: 1 },
    { day: '2026-12-22', kind: 'device', key: 'Phone', count: 4 },
    { day: '2026-12-22', kind: 'device', key: 'Computer', count: 1 },
    // Outside the range, and a row kind the page doesn't know: both left out.
    { day: '2026-12-01', kind: 'total', key: 'visits', count: 999 },
    { day: '2026-12-22', kind: 'total', key: 'weird', count: 50 }
  ];
  const s = summarizeVisits(rows, days);
  assert.equal(s.visits, 15);
  assert.equal(s.views, 42);
  assert.deepEqual(s.byDay.get('2026-12-21'), { visits: 10, views: 30 });
  assert.deepEqual(s.byDay.get('2026-12-22'), { visits: 5, views: 12 });
  assert.deepEqual(s.paths[0], { key: '/', count: 13 });
  assert.deepEqual(s.sources, [
    { key: 'Google', count: 7 },
    { key: 'Instagram', count: 3 }
  ]);
  assert.deepEqual(s.devices, [
    { key: 'Phone', count: 4 },
    { key: 'Computer', count: 1 }
  ]);
  assert.deepEqual(s.steps, { productViews: 9, cart: 3, checkout: 2, orderPlaced: 1 });
});

test('page names are friendly', () => {
  assert.equal(pageLabel('/'), 'Home');
  assert.equal(pageLabel('/second-hand'), 'Second-hand');
  assert.equal(pageLabel(`/products/${PRODUCT_A}`), 'Product page');
  assert.equal(pageLabel('/other'), 'Other addresses');
});

/* ---------- The route, end to end, with in-memory data ---------- */

let visitRows = [];
let orders = [];

const fakeQuery = (value) => {
  const q = {
    sort: () => q,
    lean: async () => value()
  };
  return q;
};

SiteVisit.find = (filter) =>
  fakeQuery(() =>
    visitRows.filter((r) => filter.day.$in.includes(r.day) && (!filter.kind || r.kind === filter.kind))
  );
SiteVisit.findOne = () =>
  fakeQuery(() => [...visitRows].filter((r) => r.kind === 'total' && r.key === 'views').sort((a, b) => a.day.localeCompare(b.day))[0] || null);

Product.find = (filter) =>
  fakeQuery(() =>
    filter._id.$in.map(String).includes(PRODUCT_A)
      ? [{ _id: new mongoose.Types.ObjectId(PRODUCT_A), name: 'JBL Flip 6', images: ['https://example.com/flip.webp'] }]
      : []
  );

// Enough of Mongo's $group to answer the three order questions the service asks.
Order.aggregate = async (pipeline) => {
  const match = pipeline[0].$match;
  const within = (date, range) => date >= range.$gte && date < range.$lt;
  const day = (date) => shopDay(date);
  if (match.createdAt) {
    const rows = orders.filter((o) => within(o.createdAt, match.createdAt));
    const grouped = new Map();
    rows.forEach((o) => {
      const g = grouped.get(day(o.createdAt)) || { _id: day(o.createdAt), placed: 0, cancelled: 0 };
      g.placed += 1;
      if (o.status === 'Cancelled') g.cancelled += 1;
      grouped.set(g._id, g);
    });
    return [...grouped.values()];
  }
  const delivered = orders.filter((o) => o.status === 'Completed' && within(o.completedAt, match.completedAt));
  if (pipeline.some((stage) => stage.$unwind)) {
    const ids = pipeline.find((stage) => stage.$match?.['items.productId']).$match['items.productId'].$in.map(String);
    const sold = new Map();
    delivered.forEach((o) =>
      o.items.forEach((item) => {
        if (ids.includes(item.productId)) sold.set(item.productId, (sold.get(item.productId) || 0) + item.quantity);
      })
    );
    return [...sold.entries()].map(([id, quantity]) => ({ _id: new mongoose.Types.ObjectId(id), quantity }));
  }
  const grouped = new Map();
  delivered.forEach((o) => {
    const g = grouped.get(day(o.completedAt)) || { _id: day(o.completedAt), revenue: 0, delivered: 0 };
    g.revenue += o.total;
    g.delivered += 1;
    grouped.set(g._id, g);
  });
  return [...grouped.values()];
};

const app = express();
app.use('/admin/analytics', require('../routes/analytics'));
let server;
let base;
test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/admin/analytics/traffic`;
});
test.after(() => server.close());

test('the traffic route puts visits next to orders and sales', async () => {
  const today = shopDay();
  const days = rangeDays('7d').days;
  const yesterday = days[days.length - 2];
  const lastWeek = rangeDays('7d').previousDays[3];
  visitRows = [
    { day: yesterday, kind: 'total', key: 'visits', count: 20 },
    { day: yesterday, kind: 'total', key: 'views', count: 50 },
    { day: today, kind: 'total', key: 'visits', count: 20 },
    { day: today, kind: 'total', key: 'views', count: 30 },
    { day: today, kind: 'path', key: '/', count: 18 },
    { day: today, kind: 'path', key: `/products/${PRODUCT_A}`, count: 12 },
    { day: today, kind: 'source', key: 'Google', count: 25 },
    { day: lastWeek, kind: 'total', key: 'visits', count: 10 },
    { day: lastWeek, kind: 'total', key: 'views', count: 25 }
  ];
  const now = new Date();
  orders = [
    { createdAt: now, status: 'Completed', completedAt: now, total: 120, items: [{ productId: PRODUCT_A, quantity: 2 }] },
    { createdAt: now, status: 'Cancelled', total: 50, items: [] }
  ];

  const res = await fetch(`${base}?range=7d`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.range, '7d');
  assert.equal(body.to, today);
  assert.equal(body.countingSince, lastWeek);
  assert.equal(body.totals.visits, 40);
  assert.equal(body.totals.views, 80);
  assert.equal(body.totals.pagesPerVisit, 2);
  assert.equal(body.totals.orders, 2);
  assert.equal(body.totals.cancelled, 1);
  assert.equal(body.totals.conversion, 0.05);
  assert.equal(body.totals.revenue, 120);
  assert.equal(body.previous.visits, 10);
  assert.equal(body.byDay.length, 7);
  assert.deepEqual(body.byDay[6], { date: today, visits: 20, views: 30, orders: 2, revenue: 120 });
  assert.deepEqual(body.pages, [{ path: '/', label: 'Home', views: 18 }]);
  assert.deepEqual(body.products, [
    { _id: PRODUCT_A, name: 'JBL Flip 6', image: 'https://example.com/flip.webp', views: 12, sold: 2 }
  ]);
  assert.deepEqual(body.sources, [{ key: 'Google', count: 25 }]);
});

test('with no visits yet, the page still loads with zeros', async () => {
  visitRows = [];
  orders = [];
  const res = await fetch(`${base}?range=today`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.countingSince, null);
  assert.equal(body.totals.visits, 0);
  assert.equal(body.totals.conversion, 0);
  assert.equal(body.byDay.length, 1);
  assert.deepEqual(body.products, []);
});
