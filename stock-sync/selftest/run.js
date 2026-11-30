// Offline self-test: fake QuickBooks, fake GitHub, fake database. Runs on Node 12.
// node selftest/run.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseItems } = require('../lib/qb');
const { buildPlan, checkPlan, suggest } = require('../lib/plan');

let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed += 1; console.log('  ok  ' + name); });

const QBXML = `<?xml version="1.0" ?><QBXML><QBXMLMsgsRs>
<ItemInventoryQueryRs requestID="1" statusCode="0" statusSeverity="Info" statusMessage="Status OK">
<ItemInventoryRet><ListID>80000001-1</ListID><Name>JBL FLIP 6 BLUE</Name><FullName>AUDIO:JBL FLIP 6 BLUE</FullName><IsActive>true</IsActive>
<ParentRef><ListID>X</ListID><FullName>AUDIO</FullName></ParentRef><ManufacturerPartNumber>JBLFLIP6BLU</ManufacturerPartNumber>
<SalesDesc>JBL Flip 6 portable speaker blue</SalesDesc><SalesPrice>129.00</SalesPrice><PurchaseCost>90.00</PurchaseCost><QuantityOnHand>4</QuantityOnHand></ItemInventoryRet>
<ItemInventoryRet><ListID>80000002-1</ListID><Name>PS5 SLIM</Name><FullName>GAMING:PS5 SLIM</FullName><SalesPrice>520</SalesPrice><QuantityOnHand>-2</QuantityOnHand></ItemInventoryRet>
<ItemInventoryRet><ListID>80000003-1</ListID><Name>LOGI G102</Name><FullName>LOGI G102</FullName><SalesPrice>25</SalesPrice><QuantityOnHand>10</QuantityOnHand></ItemInventoryRet>
<ItemInventoryRet><ListID>80000004-1</ListID><Name>INSTALL WINDOWS</Name><FullName>INSTALL WINDOWS</FullName><SalesPrice>15</SalesPrice><QuantityOnHand>0</QuantityOnHand></ItemInventoryRet>
<ItemInventoryRet><ListID>80000005-1</ListID><Name>HP 250 G9</Name><FullName>LAPTOPS:HP 250 G9</FullName><SalesPrice>900</SalesPrice><QuantityOnHand>3</QuantityOnHand></ItemInventoryRet>
</ItemInventoryQueryRs></QBXMLMsgsRs></QBXML>`;

const catalog0 = [
  { id: 'a'.repeat(24), name: 'JBL Flip 6 Portable Speaker – Blue', brand: 'JBL', category: 'Audio', price: 119, stock: 6, reserved: 1, published: true },
  { id: 'b'.repeat(24), name: 'PlayStation 5 Slim', brand: 'Sony', category: 'Gaming', price: 520, stock: 1, reserved: 0, published: true },
  { id: 'c'.repeat(24), name: 'HP 250 G9 Laptop', brand: 'HP', category: 'Laptops', price: 450, stock: 2, reserved: 0, published: true },
  { id: 'd'.repeat(24), name: 'Old cable', brand: 'Generic', category: 'Cables & Adapters', price: 3, stock: 9, reserved: 0, published: true }
];

(async () => {
  console.log('QuickBooks parsing');
  const items = parseItems(QBXML);
  await ok('reads all items, keeps no cost', () => {
    assert.strictEqual(items.length, 5);
    assert.strictEqual(items[0].price, 129);
    assert.strictEqual(items[0].sku, 'JBLFLIP6BLU');
    assert.strictEqual(items[0].parent, 'AUDIO');
    assert.ok(!('PurchaseCost' in items[0]) && !JSON.stringify(items).includes('90.00'));
  });
  await ok('single item response', () => {
    const one = parseItems(QBXML.replace(/<ItemInventoryRet><ListID>80000002[\s\S]*<\/ItemInventoryRet>\n<\/ItemInventoryQueryRs>/, '</ItemInventoryQueryRs>'));
    assert.strictEqual(one.length, 1);
  });

  console.log('Planning');
  const mapping = { '80000001-1': 'a'.repeat(24), '80000002-1': 'b'.repeat(24), '80000004-1': 'ignore', '80000005-1': 'c'.repeat(24) };
  const plan = buildPlan({ qbItems: items, catalog: catalog0, mapping, creates: [{ qbId: '80000003-1', name: 'Logitech G102 Lightsync Gaming Mouse', brand: 'Logitech', category: 'Accessories', subcategory: 'Gaming Mice' }], date: '2026-12-01', runId: 'R1' });
  await ok('stock and price diffs, negatives become 0', () => {
    const jbl = plan.updates.find((u) => u.qbId === '80000001-1');
    assert.deepStrictEqual(jbl.set, { stock: 4, price: 129 });
    assert.deepStrictEqual(jbl.from, { stock: 6, price: 119 });
    const ps5 = plan.updates.find((u) => u.qbId === '80000002-1');
    assert.deepStrictEqual(ps5.set, { stock: 0 });
  });
  await ok('drafts take price and stock from QuickBooks', () => {
    assert.strictEqual(plan.creates.length, 1);
    assert.strictEqual(plan.creates[0].price, 25);
    assert.strictEqual(plan.creates[0].stock, 10);
  });
  await ok('unlinked lists', () => {
    assert.strictEqual(plan.unmatchedQb.length, 0);
    assert.deepStrictEqual(plan.unlinkedProducts.map((p) => p.name), ['Old cable']);
  });
  const checked = checkPlan(plan, { date: '2026-12-01', runId: 'R1', qbCount: 5, previousQbCount: 5, linkedCount: 3 });
  await ok('big price jump is held, stock still applies', () => {
    assert.ok(checked.ok);
    const hp = checked.updates.find((u) => u.qbId === '80000005-1');
    assert.deepStrictEqual(hp.set, { stock: 3 });
    assert.ok(checked.held.some((h) => /big jump/.test(h.reason)));
  });
  await ok('wrong day or run stops everything', () => {
    assert.strictEqual(checkPlan(plan, { date: '2026-12-02', runId: 'R1', qbCount: 5, linkedCount: 3 }).ok, false);
    assert.strictEqual(checkPlan(plan, { date: '2026-12-01', runId: 'R2', qbCount: 5, linkedCount: 3 }).ok, false);
  });
  await ok('QuickBooks list shrinking a lot stops everything', () => {
    assert.strictEqual(checkPlan(plan, { date: '2026-12-01', runId: 'R1', qbCount: 2, previousQbCount: 900, linkedCount: 3 }).ok, false);
  });
  await ok('too many changes at once stops everything', () => {
    const many = { date: 'D', runId: 'R', creates: [], updates: Array.from({ length: 30 }, (_, i) => ({ productId: 'p' + i, name: 'x', from: { stock: 1 }, set: { stock: 2 } })) };
    assert.strictEqual(checkPlan(many, { date: 'D', runId: 'R', qbCount: 40, linkedCount: 40 }).ok, false);
    assert.strictEqual(checkPlan(many, { date: 'D', runId: 'R', qbCount: 100, linkedCount: 100 }).ok, true);
  });
  await ok('drafts missing brand or price are held', () => {
    const p = { date: 'D', runId: 'R', updates: [], creates: [{ qbId: 'q', name: 'X', brand: '', category: 'Audio', price: 5 }, { qbId: 'r', name: 'Y', brand: 'B', category: 'Audio', price: 0 }] };
    const c = checkPlan(p, { date: 'D', runId: 'R', qbCount: 1, linkedCount: 0 });
    assert.strictEqual(c.creates.length, 0);
    assert.strictEqual(c.held.length, 2);
  });
  await ok('two QuickBooks items on one product are skipped', () => {
    const p = buildPlan({ qbItems: items, catalog: catalog0, mapping: { '80000001-1': 'a'.repeat(24), '80000003-1': 'a'.repeat(24) }, creates: [], date: 'D', runId: 'R' });
    assert.strictEqual(p.updates.length, 0);
    assert.ok(p.notes.some((n) => n.type === 'many-to-one'));
  });
  await ok('suggestions find the matching product', () => {
    const s = suggest(items, catalog0, {}, 2);
    const hp = s.find((x) => x.qb.id === '80000005-1');
    assert.strictEqual(hp.candidates[0].id, 'c'.repeat(24));
  });

  console.log('Daily run with fakes');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-sync-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ mongodbUri: 'mongodb://fake/ace', github: { owner: 'o', repo: 'r', token: 't' }, mode: 'apply', waitMinutes: 1 }));
  process.env.ACE_SYNC_HOME = home;
  process.env.ACE_SYNC_POLL_MS = '20';

  // fake GitHub
  const files = { 'mapping.json': JSON.stringify(mapping), 'latest/run.json': JSON.stringify({ qbCount: 5 }) };
  const ghFake = { client: () => ({ check: async () => ({ private: true }), read: async (p) => (p in files ? files[p] : null), write: async (p, c) => { files[p] = c; } }) };
  // fake database
  const oid = (s) => ({ s, toString: () => s, equals: (o) => String(o) === s });
  const docs = catalog0.map((p) => ({ _id: p.id, name: p.name, price: p.price, stock: p.stock, reserved: p.reserved, published: true, brand: p.brand, category: p.category, images: [] }));
  const matches = (doc, filter) => Object.keys(filter).every((k) => String(doc[k]) === String(filter[k]));
  const coll = (arr) => ({
    find: () => ({ toArray: async () => arr.slice() }),
    findOne: async (f) => arr.find((d) => matches(d, f)) || null,
    countDocuments: async () => arr.length,
    updateOne: async (f, u, o) => {
      const d = arr.find((x) => matches(x, f));
      if (!d) { if (o && o.upsert) arr.push(Object.assign({}, f, u.$setOnInsert)); return { modifiedCount: 0 }; }
      Object.assign(d, u.$set || {});
      return { modifiedCount: 1 };
    },
    insertOne: async (d) => { const id = 'e'.repeat(24); arr.push(Object.assign({ _id: id }, d)); return { insertedId: id }; }
  });
  const brands = [];
  const dbFake = Object.assign({}, require('../lib/db'), {
    connect: async () => ({ close: async () => {} }),
    collections: () => ({ products: coll(docs), brands: coll(brands), categories: coll([]) })
  });
  require.cache[require.resolve('../lib/github')] = { exports: ghFake };
  require.cache[require.resolve('../lib/db')] = { exports: dbFake };
  require.cache[require.resolve('../lib/qb')] = { exports: { exportItems: async () => items, parseItems } };
  // pretend an admin edit happened on the PS5 after the export: that update must be skipped
  const realWrite = ghFake.client;
  const { run } = require('../sync');

  // play Claude: as soon as run.json is uploaded, write the change list
  const claude = setInterval(() => {
    const r = JSON.parse(files['latest/run.json']);
    if (!r.runId || files['changes/' + r.date + '.json']) return;
    const p = buildPlan({ qbItems: JSON.parse(files['latest/qb-items.json']), catalog: JSON.parse(files['latest/catalog.json']), mapping, creates: [{ qbId: '80000003-1', name: 'Logitech G102 Gaming Mouse', brand: 'Logitech', category: 'Accessories' }], date: r.date, runId: r.runId });
    files['changes/' + r.date + '.json'] = JSON.stringify(p);
    docs[1].stock = 3; // admin edit
  }, 5);
  await run();
  clearInterval(claude);
  void realWrite;

  const appliedKey = Object.keys(files).find((k) => k.startsWith('applied/'));
  const applied = JSON.parse(files[appliedKey]);
  await ok('applied and reported', () => assert.strictEqual(applied.status, 'applied'));
  await ok('database updated, held price untouched', () => {
    const jbl = docs.find((d) => d._id === 'a'.repeat(24));
    assert.strictEqual(jbl.stock, 4);
    assert.strictEqual(jbl.price, 129);
    const hp = docs.find((d) => d._id === 'c'.repeat(24));
    assert.strictEqual(hp.stock, 3);
    assert.strictEqual(hp.price, 450);
    assert.strictEqual(hp.reserved, 0);
  });
  await ok('admin edit made meanwhile is not overwritten', () => {
    assert.strictEqual(docs[1].stock, 3);
    assert.ok(applied.result.skipped.some((s) => /admin app/.test(s.reason)));
  });
  await ok('draft created hidden, linked, brand added', () => {
    const draft = docs.find((d) => d.name === 'Logitech G102 Gaming Mouse');
    assert.strictEqual(draft.published, false);
    assert.strictEqual(draft.stock, 10);
    assert.strictEqual(JSON.parse(files['mapping.json'])['80000003-1'], 'e'.repeat(24));
    assert.ok(brands.some((b) => b.name === 'Logitech'));
  });
  await ok('no purchase cost uploaded', () => assert.ok(!/90\.00|urchase/.test(files['latest/qb-items.json'])));
  await ok('backup written', () => assert.ok(fs.readdirSync(path.join(home, 'backups')).length === 1));

  console.log('\n' + passed + ' checks passed');
})().catch((e) => {
  console.error('FAILED:', e && e.stack ? e.stack : e);
  process.exit(1);
});
