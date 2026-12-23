// ACE points in the database (services/points.js): holding points on a pending order, spending
// and earning on Completed, giving back on Cancelled, counting past orders once, changes by hand
// and expiry. Runs without a database: the three models are backed by a small in-memory store.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const PointsAccount = require('../models/PointsAccount');
const PointsEntry = require('../models/PointsEntry');
const points = require('../services/points');

// ---------- a tiny in-memory collection that understands the queries the service uses ----------
const get = (doc, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), doc);
const same = (a, b) => (a instanceof Date || b instanceof Date ? +a === +b : String(a) === String(b));

const matches = (doc, filter) =>
  Object.entries(filter).every(([key, cond]) => {
    if (key === '$or') return cond.some((f) => matches(doc, f));
    if (key === '$expr') {
      // Only shape used: { $gte: [{ $subtract: ['$balance', '$held'] }, n] }
      const [[a, b], n] = [cond.$gte[0].$subtract, cond.$gte[1]];
      return (doc[a.slice(1)] || 0) - (doc[b.slice(1)] || 0) >= n;
    }
    const value = get(doc, key);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !mongoose.isValidObjectId(cond)) {
      return Object.entries(cond).every(([op, arg]) => {
        if (op === '$ne') return !same(value, arg);
        if (op === '$in') return arg.some((x) => (x === null ? value == null : same(value, x)));
        if (op === '$gte') return value >= arg;
        if (op === '$gt') return value > arg;
        if (op === '$lte') return value != null && value <= arg;
        if (op === '$regex') return new RegExp(arg, cond.$options || '').test(value || '');
        if (op === '$options') return true;
        throw new Error(`unsupported ${op}`);
      });
    }
    return same(value, cond);
  });

const applyUpdate = (doc, update, inserting) => {
  Object.entries(update.$set || {}).forEach(([k, v]) => (doc[k] = v));
  Object.entries(update.$inc || {}).forEach(([k, v]) => (doc[k] = (doc[k] || 0) + v));
  Object.entries(update.$max || {}).forEach(([k, v]) => {
    if (doc[k] == null || v > doc[k]) doc[k] = v;
  });
  if (inserting) Object.entries(update.$setOnInsert || {}).forEach(([k, v]) => (doc[k] = v));
};

const plain = (d) => (d ? JSON.parse(JSON.stringify(d), (k, v) => (/At$/.test(k) && typeof v === 'string' ? new Date(v) : v)) : d);

const fakeQuery = (value) => {
  const q = Promise.resolve(value);
  q.lean = () => fakeQuery(value);
  q.sort = () => fakeQuery(value);
  q.limit = () => fakeQuery(value);
  return q;
};

const backModel = (Model, rows, { asDocuments = false } = {}) => {
  const wrap = (row) => (row && asDocuments ? Model.hydrate(plain(row)) : plain(row));
  Model.findById = (id) => fakeQuery(wrap(rows.find((r) => same(r._id, id))));
  Model.findOne = (f) => fakeQuery(wrap(rows.find((r) => matches(r, f))));
  Model.find = (f = {}) => fakeQuery(rows.filter((r) => matches(r, f)).map(wrap));
  Model.countDocuments = async (f = {}) => rows.filter((r) => matches(r, f)).length;
  Model.updateOne = async (f, update, options = {}) => {
    const row = rows.find((r) => matches(r, f));
    if (row) {
      applyUpdate(row, update, false);
      return { matchedCount: 1, modifiedCount: 1 };
    }
    if (options.upsert) {
      const fresh = { _id: new mongoose.Types.ObjectId(), balance: 0, held: 0, lastEarnedAt: null };
      Object.entries(f).forEach(([k, v]) => typeof v !== 'object' && (fresh[k] = v));
      applyUpdate(fresh, update, true);
      rows.push(fresh);
      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
    }
    return { matchedCount: 0, modifiedCount: 0 };
  };
  Model.findOneAndUpdate = async (f, update) => {
    const row = rows.find((r) => matches(r, f));
    if (!row) return null;
    applyUpdate(row, update, false);
    return wrap(row);
  };
  Model.create = async (doc) => {
    rows.push({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...doc });
    return doc;
  };
  Model.insertMany = async (docs) => {
    docs.forEach((d) => rows.push({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...d }));
    return docs;
  };
  Model.aggregate = async () => [{ _id: null, customers: rows.length, points: rows.reduce((s, r) => s + (r.balance || 0), 0) }];
};

let orders;
let accounts;
let entries;
const reset = () => {
  orders = [];
  accounts = [];
  entries = [];
  backModel(Order, orders, { asDocuments: true });
  backModel(PointsAccount, accounts);
  backModel(PointsEntry, entries);
};

const addOrder = (fields = {}) => {
  const order = {
    _id: new mongoose.Types.ObjectId(),
    customer: { name: 'Rita Haddad', phone: '03 123 456' },
    items: [],
    subtotal: 120,
    deliveryMethod: 'delivery',
    deliveryFee: 5,
    total: 125,
    paymentMethod: 'COD',
    status: 'Pending',
    pointsRequested: false,
    pointsUsed: 0,
    pointsDiscount: 0,
    pointsEarned: 0,
    pointsCounted: false,
    createdAt: new Date(),
    ...fields
  };
  orders.push(order);
  return order;
};

const account = (phone = '9613123456') => accounts.find((a) => a.phone === phone);
const complete = async (order) => {
  order.status = 'Completed';
  order.completedAt = order.completedAt || new Date();
  return points.settleOrderPoints(Order.hydrate(plain(order)));
};

test('a completed order earns 1 point per whole dollar of items, once', async () => {
  reset();
  const order = addOrder({ subtotal: 249.99, total: 254.99 });
  const first = await complete(order);
  assert.equal(first.earned, 249);
  assert.equal(account().balance, 249);
  assert.equal(order.pointsEarned, 249);
  assert.equal(order.pointsCounted, true);

  const again = await points.settleOrderPoints(Order.hydrate(plain(order)));
  assert.equal(again.counted, false);
  assert.equal(account().balance, 249);
  assert.equal(entries.filter((e) => e.kind === 'earn').length, 1);
});

test('the same customer typed two ways shares one balance', async () => {
  reset();
  await complete(addOrder({ customer: { name: 'Rita', phone: '+961 3 123 456' }, subtotal: 300 }));
  await complete(addOrder({ customer: { name: 'Rita', phone: '03123456' }, subtotal: 250 }));
  assert.equal(accounts.length, 1);
  assert.equal(account().balance, 550);
});

test('using points holds them and lowers the total; completing spends them and earns on the rest', async () => {
  reset();
  accounts.push({ _id: new mongoose.Types.ObjectId(), phone: '9613123456', balance: 1250, held: 0, lastEarnedAt: new Date() });
  const order = addOrder({ subtotal: 120, deliveryFee: 5, total: 125, pointsRequested: true });

  const option = await points.pointsOptionForOrder(Order.hydrate(plain(order)));
  assert.equal(option.canUse, true);
  assert.equal(option.pointsToUse, 1200);

  await points.usePointsOnOrder(order._id);
  assert.equal(order.pointsUsed, 1200);
  assert.equal(order.pointsDiscount, 12);
  assert.equal(order.total, 113);
  assert.equal(account().held, 1200);

  await assert.rejects(points.usePointsOnOrder(order._id), /already uses points/);

  await complete(order);
  assert.equal(account().held, 0);
  // 1250 - 1200 spent + 108 earned on the $108 paid for items
  assert.equal(account().balance, 158);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.points]),
    [['spend', -1200], ['earn', 108]]
  );
});

test('points held by one order cannot be used again on another', async () => {
  reset();
  accounts.push({ _id: new mongoose.Types.ObjectId(), phone: '9613123456', balance: 600, held: 0, lastEarnedAt: new Date() });
  const first = addOrder({ subtotal: 50 });
  const second = addOrder({ subtotal: 50 });
  await points.usePointsOnOrder(first._id);
  assert.equal(account().held, 600 - (600 % 100));
  await assert.rejects(points.usePointsOnOrder(second._id), /need 500/);
});

test('under 500 points nothing can be used', async () => {
  reset();
  accounts.push({ _id: new mongoose.Types.ObjectId(), phone: '9613123456', balance: 499, held: 0, lastEarnedAt: new Date() });
  const order = addOrder();
  await assert.rejects(points.usePointsOnOrder(order._id), /499 points free.*need 500/);
  assert.equal(order.total, 125);
});

test('taking points off, or cancelling, gives them back and restores the total', async () => {
  reset();
  accounts.push({ _id: new mongoose.Types.ObjectId(), phone: '9613123456', balance: 700, held: 0, lastEarnedAt: new Date() });
  const order = addOrder();
  await points.usePointsOnOrder(order._id);
  await points.removePointsFromOrder(order._id);
  assert.equal(order.pointsUsed, 0);
  assert.equal(order.total, 125);
  assert.equal(account().held, 0);

  await points.usePointsOnOrder(order._id);
  order.status = 'Cancelled';
  const result = await points.settleOrderPoints(Order.hydrate(plain(order)));
  assert.equal(result.returned, 700);
  assert.equal(account().held, 0);
  assert.equal(account().balance, 700);
});

test('counting past orders gives points for old completed orders once, and expires year-old ones', async () => {
  reset();
  const recent = new Date();
  recent.setMonth(recent.getMonth() - 2);
  const old = new Date();
  old.setMonth(old.getMonth() - 14);
  addOrder({ status: 'Completed', completedAt: recent, subtotal: 400, pointsCounted: undefined });
  addOrder({ status: 'Completed', completedAt: recent, subtotal: 150.5, pointsCounted: undefined });
  addOrder({ status: 'Completed', completedAt: old, subtotal: 900, customer: { name: 'Old Customer', phone: '76 111 222' } });
  addOrder({ status: 'Cancelled', subtotal: 999 });
  addOrder({ status: 'Pending', subtotal: 999 });

  assert.equal(await points.pastOrdersToCount(), 3);
  const result = await points.countPastOrders();
  assert.deepEqual(result, { counted: 3, points: 1450 });
  assert.equal(account().balance, 550);
  assert.equal(account('96176111222').balance, 0, 'last order over 12 months ago, so expired');
  assert.ok(entries.some((e) => e.kind === 'expire' && e.points === -900));
  assert.ok(entries.filter((e) => e.kind === 'past-order').length === 3);

  const again = await points.countPastOrders();
  assert.deepEqual(again, { counted: 0, points: 0 });
  assert.equal(await points.pastOrdersToCount(), 0);
});

test('points added by hand need a reason; removing more than is free is refused', async () => {
  reset();
  await assert.rejects(points.adjustPoints('03 123 456', 200, ''), /reason/);
  const detail = await points.adjustPoints('03 123 456', 200, 'Welcome gift');
  assert.equal(detail.account.balance, 200);
  await assert.rejects(points.adjustPoints('03 123 456', -300, 'Mistake'), /more than the customer has free/);
  const after = await points.adjustPoints('03 123 456', -50, 'Mistake');
  assert.equal(after.account.balance, 150);
});

test('if saving the history fails after the balance changed, the order is never counted twice', async () => {
  reset();
  const order = addOrder({ subtotal: 300 });
  const insertMany = PointsEntry.insertMany;
  PointsEntry.insertMany = async () => {
    throw new Error('network dropped');
  };
  try {
    const result = await complete(order);
    assert.equal(result.historyMissing, true);
  } finally {
    PointsEntry.insertMany = insertMany;
  }
  assert.equal(account().balance, 300);
  assert.equal(order.pointsCounted, true);
  assert.deepEqual(await points.countPastOrders(), { counted: 0, points: 0 });
  assert.equal(account().balance, 300);
});

test('if the balance update fails, the order is left for Count past orders', async () => {
  reset();
  const order = addOrder({ subtotal: 200 });
  const updateOne = PointsAccount.updateOne;
  PointsAccount.updateOne = async () => {
    throw new Error('network dropped');
  };
  try {
    await assert.rejects(complete(order), /network dropped/);
  } finally {
    PointsAccount.updateOne = updateOne;
  }
  assert.equal(order.pointsCounted, false);
  assert.deepEqual(await points.countPastOrders(), { counted: 1, points: 200 });
  assert.equal(account().balance, 200);
});

test('two presses at once never hold the same points twice', async () => {
  reset();
  accounts.push({ _id: new mongoose.Types.ObjectId(), phone: '9613123456', balance: 500, held: 0, lastEarnedAt: new Date() });
  const first = addOrder({ subtotal: 50 });
  const second = addOrder({ subtotal: 50 });
  const results = await Promise.allSettled([points.usePointsOnOrder(first._id), points.usePointsOnOrder(second._id)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(account().held, 500);
  assert.equal(first.pointsUsed + second.pointsUsed, 500);
});

test('Count past orders pressed twice at once counts each order once', async () => {
  reset();
  addOrder({ status: 'Completed', completedAt: new Date(), subtotal: 100 });
  addOrder({ status: 'Completed', completedAt: new Date(), subtotal: 250 });
  await Promise.all([points.countPastOrders(), points.countPastOrders()]);
  assert.equal(account().balance, 350);
  assert.equal(entries.filter((e) => e.kind === 'past-order').length, 2);
});

test('Free stuck points lets go of points held with no pending order, and keeps the rest', async () => {
  reset();
  accounts.push({ _id: new mongoose.Types.ObjectId(), phone: '9613123456', balance: 2300, held: 0, lastEarnedAt: new Date() });
  const order = addOrder({ subtotal: 10 });
  await points.usePointsOnOrder(order._id);
  assert.equal(account().held, 1000);
  // ACE Admin closed after holding 800 more points but before the order was changed.
  account().held += 800;

  const result = await points.freeStuckPoints('+961 3 123 456');
  assert.equal(result.freed, 800);
  assert.equal(account().held, 1000);
  assert.equal(account().balance, 2300);

  const again = await points.freeStuckPoints('03123456');
  assert.equal(again.freed, 0);
  assert.equal(account().held, 1000);
});
