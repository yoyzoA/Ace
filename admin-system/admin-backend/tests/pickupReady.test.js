// "Ready for pickup" tests for the admin server's order routes.
// Runs without a database: the real router and Order schema, with an in-memory store.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Order = require('../models/Order');

let store = new Map();

const matches = (order, filter) =>
  Object.entries(filter).every(([key, value]) => (key === '_id' ? String(order._id) === String(value) : order[key] === value));

Order.findById = async (id) => store.get(String(id)) || null;
Order.findOneAndUpdate = async (filter, update) => {
  const order = [...store.values()].find((o) => matches(o, filter));
  if (!order) return null;
  Object.assign(order, update.$set);
  await order.validate();
  return order;
};

const app = express();
app.use(express.json());
app.use('/admin/orders', require('../routes/orders'));
let server;
let base;
test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/admin/orders`;
});
test.after(() => server.close());
test.beforeEach(() => {
  store = new Map();
});

const addOrder = (fields = {}) => {
  const order = new Order({
    customer: { name: 'Test', phone: '+961 70 000 000', location: '' },
    items: [],
    subtotal: 20,
    deliveryMethod: 'pickup',
    deliveryFee: 0,
    total: 20,
    ...fields
  });
  store.set(String(order._id), order);
  return order;
};

const setReady = async (order, ready) => {
  const res = await fetch(`${base}/${order._id}/ready`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ready })
  });
  return { status: res.status, body: await res.json() };
};

test('a pending pickup order can be marked ready, and back', async () => {
  const order = addOrder();
  const ready = await setReady(order, true);
  assert.equal(ready.status, 200, JSON.stringify(ready.body));
  assert.ok(ready.body.readyAt);
  assert.equal(ready.body.status, 'Pending');

  const notReady = await setReady(order, false);
  assert.equal(notReady.status, 200);
  assert.equal(notReady.body.readyAt, null);
});

test('a delivery order cannot be marked ready for pickup', async () => {
  const order = addOrder({ deliveryMethod: 'delivery', customer: { name: 'T', phone: '+961 70 000 001', location: 'Jbeil' } });
  const res = await setReady(order, true);
  assert.equal(res.status, 400);
  assert.equal(store.get(String(order._id)).readyAt, null);
});

test('a finished order cannot be marked ready', async () => {
  const order = addOrder({ status: 'Completed' });
  const res = await setReady(order, true);
  assert.equal(res.status, 400);
});

test('the request must say true or false', async () => {
  const order = addOrder();
  const res = await setReady(order, 'yes');
  assert.equal(res.status, 400);
});

test('marking ready emails the customer once email is set up', async () => {
  const { setTransport } = require('../services/orderEmails');
  const sent = [];
  setTransport(async (message) => sent.push(message));
  process.env.SES_ACCESS_KEY_ID = 'AKIATESTTESTTEST';
  process.env.SES_SECRET_ACCESS_KEY = 'secret';
  process.env.MAIL_FROM = 'orders@example.com';
  try {
    const order = addOrder({ customer: { name: 'Rita', phone: '+961 70 000 002', email: 'rita@example.com' } });
    const ready = await setReady(order, true);
    assert.equal(ready.status, 200);
    assert.deepEqual(ready.body.emailStatus, { sent: true });
    assert.equal(sent.length, 1);

    const back = await setReady(order, false);
    assert.equal(back.body.emailStatus.sent, false);
    assert.equal(sent.length, 1);
  } finally {
    delete process.env.SES_ACCESS_KEY_ID;
    delete process.env.SES_SECRET_ACCESS_KEY;
    delete process.env.MAIL_FROM;
  }
});
