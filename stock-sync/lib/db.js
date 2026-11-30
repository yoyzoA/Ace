// MongoDB access for the sync: read a slim catalog, apply a reviewed change list.
// Node 12 compatible.
'use strict';
const dns = require('dns');
const { MongoClient, ObjectId } = require('mongodb');

const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8'];

const connect = async (uri, dnsServers) => {
  if (dnsServers && dnsServers.length) dns.setServers(dnsServers);
  const options = { serverSelectionTimeoutMS: 20000 };
  try {
    const client = new MongoClient(uri, options);
    await client.connect();
    return client;
  } catch (error) {
    const lookupFailed = /querySrv|queryTxt|ENOTFOUND|ESERVFAIL|ETIMEOUT|ECONNREFUSED/.test(String(error && error.message));
    if (!lookupFailed || (dnsServers && dnsServers.length) || !/mongodb\+srv:/.test(uri)) throw error;
    dns.setServers(PUBLIC_DNS);
    const client = new MongoClient(uri, options);
    await client.connect();
    return client;
  }
};

const collections = (client) => {
  const db = client.db(); // database named in the connection string
  return { products: db.collection('products'), brands: db.collection('brands'), categories: db.collection('categories') };
};

// What Claude needs to match QuickBooks items to website products. No customer data.
const readCatalog = async (products) => {
  const docs = await products
    .find({}, { projection: { name: 1, price: 1, stock: 1, reserved: 1, published: 1, category: 1, subcategory: 1, brand: 1, condition: 1, images: 1 } })
    .toArray();
  return docs.map((p) => ({
    id: String(p._id),
    name: p.name || '',
    brand: p.brand || '',
    category: p.category || '',
    subcategory: p.subcategory || '',
    price: typeof p.price === 'number' ? p.price : null,
    stock: typeof p.stock === 'number' ? p.stock : 0,
    reserved: typeof p.reserved === 'number' ? p.reserved : 0,
    published: p.published !== false,
    condition: p.condition || 'new',
    hasPhoto: Array.isArray(p.images) && p.images.length > 0
  }));
};

const toObjectId = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

/*
  Applies checked changes. Each update only lands if the product still has the values the
  plan saw ("from"), so an edit made in the admin app in the meantime is never overwritten.
*/
const applyChanges = async (cols, checked, { dryRun, backup }) => {
  const result = { updated: [], skipped: [], created: [] };
  const now = new Date();

  for (const change of checked.updates) {
    const _id = toObjectId(change.productId);
    const current = _id ? await cols.products.findOne({ _id }) : null;
    if (!current) {
      result.skipped.push({ productId: change.productId, name: change.name, reason: 'Product no longer exists.' });
      continue;
    }
    const filter = { _id };
    Object.keys(change.from).forEach((key) => {
      filter[key] = change.from[key];
    });
    const stillSame = Object.keys(change.from).every((key) => current[key] === change.from[key]);
    if (!stillSame) {
      result.skipped.push({ productId: change.productId, name: change.name, reason: 'Changed in the admin app since this morning\'s check.' });
      continue;
    }
    if (backup) backup.push(current);
    if (!dryRun) {
      const res = await cols.products.updateOne(filter, { $set: Object.assign({}, change.set, { updatedAt: now }) });
      if (!res.modifiedCount) {
        result.skipped.push({ productId: change.productId, name: change.name, reason: 'Changed while syncing.' });
        continue;
      }
    }
    result.updated.push({ productId: change.productId, name: change.name, from: change.from, to: change.set });
  }

  for (const item of checked.creates) {
    const doc = {
      name: item.name,
      price: item.price,
      category: item.category,
      subcategory: item.subcategory || '',
      brand: item.brand,
      description: item.description || '',
      specs: [],
      images: [],
      featured: false,
      published: false, // drafts: hidden until someone adds a photo and switches them on
      condition: 'new',
      stock: item.stock,
      reserved: 0,
      createdAt: now,
      updatedAt: now,
      __v: 0
    };
    let productId = 'dry-run';
    if (!dryRun) {
      const res = await cols.products.insertOne(doc);
      productId = String(res.insertedId);
      // keep the admin app's brand and category pickers complete
      await cols.brands.updateOne({ name: item.brand }, { $setOnInsert: { name: item.brand, createdAt: now, updatedAt: now } }, { upsert: true });
      await cols.categories.updateOne({ name: item.category }, { $setOnInsert: { name: item.category, createdAt: now, updatedAt: now } }, { upsert: true });
    }
    result.created.push({ qbId: item.qbId, productId, name: item.name });
  }

  return result;
};

module.exports = { connect, collections, readCatalog, applyChanges };
