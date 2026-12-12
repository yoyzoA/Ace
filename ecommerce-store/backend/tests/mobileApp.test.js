// Tests for the ACE Admin phone app's routes (/api/mobile). No database needed: the models are
// replaced with small in-memory stand-ins, and requests go through a real local Express server.
// Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');

process.env.MOBILE_ADMIN_PASSWORD = 'correct horse battery';
process.env.MOBILE_SESSION_SECRET = 'x'.repeat(40);

const Order = require('../models/Order');
const Product = require('../models/Product');
const Device = require('../models/Device');
const SiteVisit = require('../models/SiteVisit');
const auth = require('../mobile/auth');
const { dayStart, rangeDays } = require('../mobile/days');
const router = require('../mobile/routes');

// ---------- in-memory stand-ins ----------
let orders = [];
let products = new Map();
let devices = [];

const chain = (value) => {
  const q = Promise.resolve(value);
  q.sort = () => q;
  q.limit = (n) => chain(value.slice(0, n));
  q.lean = () => q;
  q.session = () => q;
  return q;
};

Order.find = (filter = {}) => {
  let list = [...orders].sort((a, b) => b.createdAt - a.createdAt);
  if (filter.status) list = list.filter((o) => o.status === filter.status);
  if (filter.createdAt?.$lt) list = list.filter((o) => o.createdAt < filter.createdAt.$lt);
  return chain(list);
};
Order.findById = (id) => {
  const order = orders.find((o) => String(o._id) === String(id));
  if (order) order.save = async () => order;
  return chain(order || null);
};
Order.updateOne = async () => ({ matchedCount: 1 });
Product.updateOne = async (filter, update) => {
  const p = products.get(String(filter._id));
  if (!p) return { matchedCount: 0 };
  if (filter.reserved?.$gte !== undefined && p.reserved < filter.reserved.$gte) return { matchedCount: 0 };
  if (filter.stock?.$gte !== undefined && p.stock < filter.stock.$gte) return { matchedCount: 0 };
  Object.entries(update.$inc).forEach(([k, v]) => {
    p[k] += v;
  });
  return { matchedCount: 1 };
};
mongoose.startSession = async () => ({ withTransaction: async (fn) => fn(), endSession: () => {} });
Device.countDocuments = async () => devices.length;
let lastDeviceUpdate = null;
Device.updateOne = async (filter, update) => {
  lastDeviceUpdate = update;
  if (!devices.includes(filter.token)) devices.push(filter.token);
};
Device.deleteOne = async (filter) => {
  devices = devices.filter((t) => t !== filter.token);
};

// ---------- a local server ----------
let base;
let server;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/mobile', router);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/mobile`;
});
test.after(() => server.close());

test.beforeEach(() => {
  auth._resetLimits();
  orders = [];
  products = new Map();
  devices = [];
});

const call = async (path, { method = 'GET', body, token } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json(), headers: res.headers };
};

const signIn = async () => (await call('/login', { method: 'POST', body: { password: process.env.MOBILE_ADMIN_PASSWORD } })).body.token;

const id = () => new mongoose.Types.ObjectId();
const addOrder = (fields) => {
  const order = { _id: id(), status: 'Pending', total: 50, items: [], customer: { name: 'A', phone: '1', location: 'B' }, createdAt: new Date(), ...fields };
  orders.push(order);
  return order;
};

// ---------- sign-in ----------
test('the right password gives a session; a wrong one does not', async () => {
  const ok = await call('/login', { method: 'POST', body: { password: process.env.MOBILE_ADMIN_PASSWORD } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  assert.ok(new Date(ok.body.expiresAt) > new Date());
  const bad = await call('/login', { method: 'POST', body: { password: 'nope' } });
  assert.equal(bad.status, 401);
});

test('five wrong passwords pause sign-in from that address', async () => {
  for (let i = 0; i < 5; i += 1) await call('/login', { method: 'POST', body: { password: 'wrong' } });
  const locked = await call('/login', { method: 'POST', body: { password: process.env.MOBILE_ADMIN_PASSWORD } });
  assert.equal(locked.status, 429);
  assert.match(locked.body.message, /Try again in 15 minutes/);
});

test('everything but sign-in needs a session, and answers are never cached', async () => {
  const res = await call('/orders');
  assert.equal(res.status, 401);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.equal((await call('/orders', { token: 'made.up' })).status, 401);
});

test('a session ends when the password changes, when it expires, or if it was altered', async () => {
  const { token } = auth.createSession();
  assert.ok(auth.readSession(token));
  assert.equal(auth.readSession(token, Date.now() + 91 * 86400_000), null);
  const [payload, sig] = token.split('.');
  assert.equal(auth.readSession(`${payload}x.${sig}`), null);

  const saved = process.env.MOBILE_ADMIN_PASSWORD;
  process.env.MOBILE_ADMIN_PASSWORD = 'a brand new password';
  assert.equal(auth.readSession(token), null);
  process.env.MOBILE_ADMIN_PASSWORD = saved;
  assert.ok(auth.readSession(token));
});

test('phone sign-in stays off until the server has a long enough password and secret', async () => {
  const saved = process.env.MOBILE_ADMIN_PASSWORD;
  process.env.MOBILE_ADMIN_PASSWORD = 'short';
  const res = await call('/login', { method: 'POST', body: { password: 'short' } });
  assert.equal(res.status, 503);
  assert.match(res.body.message, /isn't set up/);
  process.env.MOBILE_ADMIN_PASSWORD = saved;
});

// ---------- orders ----------
test('orders list newest first, filtered by status, 30 at a time', async () => {
  const token = await signIn();
  for (let i = 0; i < 32; i += 1) addOrder({ createdAt: new Date(Date.UTC(2026, 11, 1, i)) });
  addOrder({ status: 'Completed', createdAt: new Date(Date.UTC(2026, 11, 5)) });

  const first = await call('/orders?status=Pending', { token });
  assert.equal(first.status, 200);
  assert.equal(first.body.orders.length, 30);
  assert.equal(first.body.hasMore, true);
  assert.ok(first.body.orders.every((o) => o.status === 'Pending'));

  const next = await call(`/orders?status=Pending&before=${encodeURIComponent(first.body.orders[29].createdAt)}`, { token });
  assert.equal(next.body.orders.length, 2);
  assert.equal(next.body.hasMore, false);

  const all = await call('/orders?status=all', { token });
  assert.equal(all.body.orders.length, 30);
});

test('marking an order delivered takes its items out of stock', async () => {
  const token = await signIn();
  const product = { _id: id(), stock: 5, reserved: 2 };
  products.set(String(product._id), product);
  const order = addOrder({ items: [{ productId: product._id, name: 'Mouse', price: 20, quantity: 2 }] });

  const res = await call(`/orders/${order._id}/status`, { method: 'PATCH', body: { status: 'Completed' }, token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'Completed');
  assert.ok(res.body.completedAt);
  assert.deepEqual([product.stock, product.reserved], [3, 0]);

  const again = await call(`/orders/${order._id}/status`, { method: 'PATCH', body: { status: 'Cancelled' }, token });
  assert.equal(again.status, 400);
});

test('cancelling releases the reservation and keeps the stock', async () => {
  const token = await signIn();
  const product = { _id: id(), stock: 5, reserved: 1 };
  products.set(String(product._id), product);
  const order = addOrder({ items: [{ productId: product._id, name: 'Cable', price: 8, quantity: 1 }] });
  const res = await call(`/orders/${order._id}/status`, { method: 'PATCH', body: { status: 'Cancelled' }, token });
  assert.equal(res.status, 200);
  assert.deepEqual([product.stock, product.reserved], [5, 0]);
});

test('an order can only go to delivered or cancelled', async () => {
  const token = await signIn();
  const order = addOrder({});
  assert.equal((await call(`/orders/${order._id}/status`, { method: 'PATCH', body: { status: 'Pending' }, token })).status, 400);
  assert.equal((await call('/orders/not-an-id/status', { method: 'PATCH', body: { status: 'Completed' }, token })).status, 400);
});

// ---------- alerts ----------
test('a phone can sign up for alerts and drop out again', async () => {
  const token = await signIn();
  const alertToken = 'f'.repeat(40);
  assert.equal((await call('/devices', { method: 'POST', body: { token: alertToken }, token })).status, 200);
  assert.equal((await call('/me', { token })).body.devices, 1);
  // The phone is tied to this sign-in, so a new password or an ended sign-in stops its alerts.
  assert.equal(lastDeviceUpdate.$set.sessionVersion, auth.passwordVersion());
  assert.ok(lastDeviceUpdate.$set.sessionExpiresAt.getTime() > Date.now());
  await call('/devices', { method: 'DELETE', body: { token: alertToken }, token });
  assert.equal((await call('/me', { token })).body.devices, 0);
  assert.equal((await call('/devices', { method: 'POST', body: { token: 'short' }, token })).status, 400);
});

// ---------- stats ----------
test('Beirut days start at the right moment in winter and summer', () => {
  assert.equal(dayStart('2026-12-12').toISOString(), '2026-12-11T22:00:00.000Z');
  assert.equal(dayStart('2026-07-01').toISOString(), '2026-06-30T21:00:00.000Z');
  const { days, start, end } = rangeDays('7d', new Date('2026-12-12T10:00:00Z'));
  assert.deepEqual(days, ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
  assert.equal(start.toISOString(), '2026-12-05T22:00:00.000Z');
  assert.equal(end.toISOString(), '2026-12-12T22:00:00.000Z');
  assert.equal(rangeDays('today', new Date('2026-12-11T23:30:00Z')).days[0], '2026-12-12');
});

test('the stats screen adds up sales, orders and visits per day', async () => {
  const token = await signIn();
  const today = rangeDays('today').days[0];
  const productId = '6759aa000000000000a1b2c3';

  Order.aggregate = async (pipeline) => {
    const match = pipeline[0].$match;
    if (pipeline.some((s) => s.$unwind)) return [{ name: 'JBL Flip 6', quantity: 3, revenue: 300 }];
    if (match.status === 'Pending') return [{ _id: null, count: 2, value: 120 }];
    if (match.completedAt) return [{ _id: today, revenue: 400, count: 4 }];
    return [{ _id: today, count: 6, cancelled: 1 }];
  };
  Product.aggregate = async () => [{ _id: 'p', name: 'HP 305 ink', available: 1 }];
  Product.find = () => chain([{ _id: productId, name: 'JBL Flip 6' }]);
  SiteVisit.find = () =>
    chain([
      { day: today, kind: 'total', key: 'visits', count: 40 },
      { day: today, kind: 'total', key: 'views', count: 130 },
      { day: today, kind: 'path', key: '/', count: 50 },
      { day: today, kind: 'path', key: `/products/${productId}`, count: 20 },
      { day: today, kind: 'source', key: 'Google', count: 25 },
      { day: today, kind: 'source', key: 'Direct', count: 15 },
      { day: today, kind: 'device', key: 'Phone', count: 33 }
    ]);

  const res = await call('/stats?range=7d', { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const s = res.body;
  assert.equal(s.byDay.length, 7);
  assert.equal(s.to, today);
  assert.deepEqual(s.sales, { revenue: 400, delivered: 4, averageOrderValue: 100 });
  assert.deepEqual(s.orders, { placed: 6, cancelled: 1, pending: 2, pendingValue: 120 });
  assert.deepEqual(s.byDay[6], { date: today, revenue: 400, orders: 6, visits: 40, views: 130 });
  assert.equal(s.traffic.visits, 40);
  assert.equal(s.traffic.views, 130);
  assert.deepEqual(s.traffic.sources[0], { key: 'Google', count: 25 });
  assert.equal(s.traffic.pages[1].name, 'JBL Flip 6');
  assert.equal(s.topProducts[0].name, 'JBL Flip 6');
  assert.equal(s.lowStock[0].available, 1);
});
