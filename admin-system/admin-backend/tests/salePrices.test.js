// Sale price tests for the admin server's product routes.
// Runs without a database: the real router and Product schema, with an in-memory store.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Product = require('../models/Product');

let store = new Map();
let lastBulkSet = null;

Product.create = async (doc) => {
  const p = new Product(doc);
  await p.validate();
  store.set(String(p._id), p);
  return p;
};
Product.findById = async (id) => store.get(String(id)) || null;
Product.prototype.save = async function save() {
  await this.validate();
  store.set(String(this._id), this);
  return this;
};
Product.updateMany = async (filter, update) => {
  lastBulkSet = update.$set;
  let n = 0;
  filter._id.$in.forEach((id) => {
    const p = store.get(String(id));
    if (p) {
      Object.assign(p, update.$set);
      n += 1;
    }
  });
  return { matchedCount: n, modifiedCount: n };
};

const app = express();
app.use(express.json());
app.use('/admin/products', require('../routes/products'));
let server;
let base;
test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/admin/products`;
});
test.after(() => server.close());
test.beforeEach(() => {
  store = new Map();
  lastBulkSet = null;
});

const send = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const newProduct = (extra) => send('POST', '/', { name: 'JBL Flip 6', category: 'Audio', brand: 'JBL', price: 129, stock: 4, ...extra });

test('create with a sale price saves it', async () => {
  const res = await newProduct({ salePrice: 99 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.salePrice, 99);
  assert.equal(res.body.price, 129);
});

test('create without a sale price saves no sale', async () => {
  const res = await newProduct({});
  assert.equal(res.status, 201);
  assert.equal(res.body.salePrice, null);
});

test('a sale price equal to or above the normal price is refused', async () => {
  for (const salePrice of [129, 150]) {
    const res = await newProduct({ salePrice });
    assert.equal(res.status, 400, `salePrice ${salePrice}`);
    assert.match(res.body.message, /lower than the normal price/);
  }
  assert.equal(store.size, 0);
});

test('editing adds, changes and ends a sale', async () => {
  const { body } = await newProduct({});
  const id = body._id;
  let res = await send('PUT', `/${id}`, { salePrice: 110 });
  assert.equal(res.body.salePrice, 110);
  res = await send('PUT', `/${id}`, { salePrice: 89.999 });
  assert.equal(res.body.salePrice, 90); // rounded to cents
  res = await send('PUT', `/${id}`, { salePrice: null });
  assert.equal(res.body.salePrice, null);
});

test('raising the normal price keeps the sale; lowering it to the sale price ends the sale', async () => {
  const { body } = await newProduct({ salePrice: 99 });
  let res = await send('PUT', `/${body._id}`, { price: 139 });
  assert.equal(res.body.price, 139);
  assert.equal(res.body.salePrice, 99);
  res = await send('PUT', `/${body._id}`, { price: 95 });
  assert.equal(res.body.price, 95);
  assert.equal(res.body.salePrice, null);
});

test('editing other fields leaves the sale alone', async () => {
  const { body } = await newProduct({ salePrice: 99 });
  const res = await send('PUT', `/${body._id}`, { stock: 7, published: false });
  assert.equal(res.body.salePrice, 99);
  assert.equal(res.body.stock, 7);
});

test('bulk "End sale" clears sales and cannot set a price', async () => {
  const a = (await newProduct({ salePrice: 99 })).body;
  const b = (await newProduct({ salePrice: 100 })).body;
  let res = await send('POST', '/bulk', { ids: [a._id, b._id], action: 'update', set: { salePrice: null } });
  assert.equal(res.status, 200);
  assert.equal(store.get(a._id).salePrice, null);
  assert.equal(store.get(b._id).salePrice, null);
  res = await send('POST', '/bulk', { ids: [a._id], action: 'update', set: { salePrice: 5 } });
  assert.equal(lastBulkSet.salePrice, null);
});
