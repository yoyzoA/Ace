// Store pickup tests for the store API: the customer chooses delivery or pickup, and the server
// alone decides the fee. Runs without a database: the Product and Order models are backed by an
// in-memory store, but the real controller and the real Mongoose schemas (validation included) are used.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Order = require('../models/Order');
const { createOrder, DELIVERY_FEES } = require('../controllers/orderController');

// ---------- in-memory database ----------
let products = new Map();
let orders = [];
let transactions = true;

const query = (value) => {
  const q = Promise.resolve(value);
  q.session = () => q;
  return q;
};

Product.find = (filter = {}) => {
  const ids = filter._id && filter._id.$in ? filter._id.$in.map(String) : [];
  return query([...products.values()].filter((p) => ids.includes(String(p._id))));
};
Product.updateOne = async (filter, update) => {
  const p = products.get(String(filter._id));
  if (!p) return { matchedCount: 0 };
  if (filter.$expr && (p.stock || 0) - (p.reserved || 0) < filter.$expr.$gte[1]) return { matchedCount: 0 };
  Object.entries(update.$inc || {}).forEach(([k, v]) => {
    p[k] = (p[k] || 0) + v;
  });
  return { matchedCount: 1, modifiedCount: 1 };
};
Order.countDocuments = async () => 0;
Order.create = async (docs) => {
  const list = Array.isArray(docs) ? docs : [docs];
  const created = [];
  for (const doc of list) {
    const order = new Order(doc);
    await order.validate();
    orders.push(order.toObject());
    created.push(order);
  }
  return Array.isArray(docs) ? created : created[0];
};
mongoose.startSession = async () => {
  if (!transactions) throw new Error('Transaction numbers are only allowed on a replica set member or mongos');
  return { withTransaction: async (fn) => fn(), endSession: () => {} };
};

const addProduct = (fields) => {
  const p = new Product({ name: 'Item', category: 'Audio', brand: 'Brand', stock: 5, reserved: 0, ...fields });
  products.set(String(p._id), p);
  return p;
};

const place = async (body) => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  await createOrder({ body }, res);
  return res;
};

const customer = { name: 'Test Customer', phone: '+961 70 123 456', location: 'Batroun' };
const oneMouse = () => [{ productId: String(addProduct({ price: 25 })._id), quantity: 1 }];

test.beforeEach(() => {
  products = new Map();
  orders = [];
  transactions = true;
});

test('pickup orders are charged no delivery fee', async () => {
  const res = await place({ customer, items: oneMouse(), deliveryMethod: 'pickup' });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].deliveryMethod, 'pickup');
  assert.equal(orders[0].deliveryFee, 0);
  assert.equal(orders[0].total, 25);
  assert.equal(res.body.deliveryMethod, 'pickup');
  assert.equal(res.body.total, 25);
});

test('delivery orders keep the delivery fee', async () => {
  const res = await place({ customer, items: oneMouse(), deliveryMethod: 'delivery' });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].deliveryMethod, 'delivery');
  assert.equal(orders[0].deliveryFee, DELIVERY_FEES.delivery);
  assert.equal(orders[0].total, 25 + DELIVERY_FEES.delivery);
});

test('an order with no method (older website) is a delivery', async () => {
  const res = await place({ customer, items: oneMouse() });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].deliveryMethod, 'delivery');
  assert.equal(orders[0].deliveryFee, 5);
});

test('a fee or total sent by the browser is ignored', async () => {
  const res = await place({
    customer,
    items: oneMouse(),
    deliveryMethod: 'delivery',
    deliveryFee: 0,
    total: 1,
    subtotal: 1
  });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].deliveryFee, 5);
  assert.equal(orders[0].total, 30);
});

test('pickup does not need a location, and none is kept', async () => {
  const res = await place({
    customer: { name: 'Pickup Customer', phone: '+961 70 111 222', location: 'Somewhere' },
    items: oneMouse(),
    deliveryMethod: 'PICKUP'
  });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].customer.location, '');

  const noLocation = await place({
    customer: { name: 'Pickup Customer', phone: '+961 70 111 223' },
    items: oneMouse(),
    deliveryMethod: 'pickup'
  });
  assert.equal(noLocation.statusCode, 201, JSON.stringify(noLocation.body));
});

test('delivery still needs a location', async () => {
  const res = await place({
    customer: { name: 'Test Customer', phone: '+961 70 123 456', location: '  ' },
    items: oneMouse(),
    deliveryMethod: 'delivery'
  });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /delivery location/i);
  assert.equal(orders.length, 0);
});

test('an unknown method is refused', async () => {
  const res = await place({ customer, items: oneMouse(), deliveryMethod: 'drone' });
  assert.equal(res.statusCode, 400);
  assert.equal(orders.length, 0);
});

test('pickup also works when the database has no transactions', async () => {
  transactions = false;
  const res = await place({ customer, items: oneMouse(), deliveryMethod: 'pickup' });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].deliveryFee, 0);
  assert.equal(orders[0].total, 25);
});

test('an old order saved without a method reads as delivery', () => {
  const old = new Order({
    customer: { name: 'Old', phone: '+961 70 000 000', location: 'Batroun' },
    items: [],
    subtotal: 10,
    deliveryFee: 5,
    total: 15
  });
  assert.equal(old.deliveryMethod, 'delivery');
});

test('an email address is optional and kept in lower case', async () => {
  const withEmail = await place({
    customer: { ...customer, email: '  Someone@Example.COM ' },
    items: oneMouse(),
    deliveryMethod: 'pickup'
  });
  assert.equal(withEmail.statusCode, 201, JSON.stringify(withEmail.body));
  assert.equal(orders[0].customer.email, 'someone@example.com');

  const without = await place({ customer, items: oneMouse() });
  assert.equal(without.statusCode, 201, JSON.stringify(without.body));
  assert.equal(orders[1].customer.email, '');
});

test('a malformed or overlong email is refused', async () => {
  const bad = await place({ customer: { ...customer, email: 'not-an-email' }, items: oneMouse() });
  assert.equal(bad.statusCode, 400);
  const long = await place({ customer: { ...customer, email: `${'a'.repeat(120)}@example.com` }, items: oneMouse() });
  assert.equal(long.statusCode, 400);
  assert.equal(orders.length, 0);
});
