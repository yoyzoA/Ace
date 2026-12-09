// Sale price tests for the store API: what customers see and what orders are charged.
// Runs without a database: the Product and Order models are backed by an in-memory store,
// but the real controllers and the real Mongoose schemas (validation included) are used.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Order = require('../models/Order');
const { createOrder } = require('../controllers/orderController');
const { getProducts, getProductById } = require('../controllers/productController');

// ---------- in-memory database ----------
let products = new Map();
let orders = [];
let transactions = true;

const query = (value) => {
  const q = Promise.resolve(value);
  q.session = () => q;
  q.sort = () => q;
  q.lean = () => q;
  return q;
};

Product.find = (filter = {}) => {
  const ids = filter._id && filter._id.$in ? filter._id.$in.map(String) : null;
  const list = [...products.values()].filter((p) => (ids ? ids.includes(String(p._id)) : p.published !== false));
  return query(list);
};
Product.findOne = (filter) => {
  const p = products.get(String(filter._id));
  return query(p && p.published !== false ? p : null);
};
Product.updateOne = async (filter, update) => {
  const p = products.get(String(filter._id));
  if (!p) return { matchedCount: 0 };
  if (filter.$expr) {
    const needed = filter.$expr.$gte[1];
    if ((p.stock || 0) - (p.reserved || 0) < needed) return { matchedCount: 0 };
  }
  if (filter.reserved && filter.reserved.$gte !== undefined && p.reserved < filter.reserved.$gte) return { matchedCount: 0 };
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
    await order.validate(); // the real schema must accept what the controller builds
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

const call = async (handler, { body, params, query: q } = {}) => {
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
  await handler({ body: body || {}, params: params || {}, query: q || {} }, res);
  return res;
};

const customer = { name: 'Test Customer', phone: '+961 70 123 456', location: 'Batroun' };
const order = (items, extra = {}) => call(createOrder, { body: { customer, items, paymentMethod: 'COD', ...extra } });

test.beforeEach(() => {
  products = new Map();
  orders = [];
  transactions = true;
});

// ---------- orders ----------
test('an order is charged the sale price, not the normal price', async () => {
  const speaker = addProduct({ name: 'JBL Flip 6', price: 129, salePrice: 99 });
  const res = await order([{ productId: String(speaker._id), quantity: 2 }]);
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders.length, 1);
  assert.equal(orders[0].items[0].price, 99);
  assert.equal(orders[0].subtotal, 198);
  assert.equal(orders[0].deliveryFee, 5);
  assert.equal(orders[0].total, 203);
});

test('without a sale the normal price is charged', async () => {
  const mouse = addProduct({ price: 25 });
  await order([{ productId: String(mouse._id), quantity: 1 }]);
  assert.equal(orders[0].items[0].price, 25);
  assert.equal(orders[0].total, 30);
});

test('a sale price that is not below the normal price is ignored', async () => {
  const same = addProduct({ name: 'Same', price: 50, salePrice: 50 });
  const higher = addProduct({ name: 'Higher', price: 50, salePrice: 70 });
  const zero = addProduct({ name: 'Zero', price: 50, salePrice: 0 });
  await order([
    { productId: String(same._id), quantity: 1 },
    { productId: String(higher._id), quantity: 1 },
    { productId: String(zero._id), quantity: 1 }
  ]);
  assert.deepEqual(orders[0].items.map((i) => i.price), [50, 50, 50]);
  assert.equal(orders[0].subtotal, 150);
});

test('a cart mixing sale and normal items adds up correctly', async () => {
  const onSale = addProduct({ name: 'Keyboard', price: 60, salePrice: 45 });
  const normal = addProduct({ name: 'Cable', price: 8 });
  await order([
    { productId: String(onSale._id), quantity: 3 },
    { productId: String(normal._id), quantity: 2 }
  ]);
  const byName = Object.fromEntries(orders[0].items.map((i) => [i.name, i]));
  assert.equal(byName.Keyboard.price, 45);
  assert.equal(byName.Cable.price, 8);
  assert.equal(orders[0].subtotal, 3 * 45 + 2 * 8);
  assert.equal(orders[0].total, 3 * 45 + 2 * 8 + 5);
});

test('prices sent by the customer are ignored', async () => {
  const laptop = addProduct({ name: 'Laptop', price: 900, salePrice: 850 });
  await order([{ productId: String(laptop._id), quantity: 1, price: 1, salePrice: 1 }], { subtotal: 1, total: 1 });
  assert.equal(orders[0].items[0].price, 850);
  assert.equal(orders[0].total, 855);
});

test('decimal sale prices are charged exactly', async () => {
  const p = addProduct({ price: 19.99, salePrice: 14.5 });
  await order([{ productId: String(p._id), quantity: 3 }]);
  assert.equal(orders[0].items[0].price, 14.5);
  assert.equal(orders[0].subtotal, 43.5);
});

test('the sale price is charged on the fallback path without transactions too', async () => {
  transactions = false;
  const p = addProduct({ price: 100, salePrice: 80 });
  const res = await order([{ productId: String(p._id), quantity: 1 }]);
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(orders[0].items[0].price, 80);
  assert.equal(orders[0].total, 85);
});

test('stock is still reserved for sale items, and over-ordering is refused', async () => {
  const p = addProduct({ price: 100, salePrice: 80, stock: 2 });
  const ok = await order([{ productId: String(p._id), quantity: 2 }]);
  assert.equal(ok.statusCode, 201);
  assert.equal(products.get(String(p._id)).reserved, 2);
  const tooMany = await order([{ productId: String(p._id), quantity: 1 }]);
  assert.equal(tooMany.statusCode, 409);
  assert.equal(orders.length, 1);
});

// ---------- what the website receives ----------
test('the product list sends the sale price only when it applies, and no stock numbers', async () => {
  addProduct({ name: 'On sale', price: 100, salePrice: 75 });
  addProduct({ name: 'Bad sale', price: 100, salePrice: 120 });
  addProduct({ name: 'No sale', price: 100 });
  const res = await call(getProducts);
  const byName = Object.fromEntries(res.body.data.map((p) => [p.name, p]));
  assert.equal(byName['On sale'].salePrice, 75);
  assert.equal(byName['Bad sale'].salePrice, null);
  assert.equal(byName['No sale'].salePrice, null);
  res.body.data.forEach((p) => {
    assert.equal(p.price, 100);
    assert.equal('stock' in p, false);
    assert.equal('reserved' in p, false);
    assert.equal(p.inStock, true);
  });
});

test('a single product page gets the sale price too', async () => {
  const p = addProduct({ price: 40, salePrice: 30 });
  const res = await call(getProductById, { params: { id: String(p._id) } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.price, 40);
  assert.equal(res.body.data.salePrice, 30);
});
