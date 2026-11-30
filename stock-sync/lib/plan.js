// Works out what should change on the website from a QuickBooks snapshot.
// Shared by Claude's morning routine (to write the change list) and the QuickBooks PC
// (to check it again before applying). Node 12 compatible.
'use strict';

const LIMITS = {
  maxPriceChange: 0.5, // more than ±50% is held for a person to confirm
  maxShareChanged: 0.6, // if more than 60% of linked products would change, stop: something is off
  minLinkedForShareCheck: 20,
  maxCreatesPerDay: 50,
  minQbItemsRatio: 0.5 // fewer than half of yesterday's QuickBooks items: stop
};

const wholeStock = (qty) => Math.max(0, Math.floor(Number(qty) || 0));
const money = (n) => Math.round(Number(n) * 100) / 100;

/*
  qbItems:  [{ id, fullName, price, qty, ... }]           from QuickBooks
  catalog:  [{ id, name, price, stock, ... }]             from the website database
  mapping:  { qbListId: productId | "ignore" }            kept in the sync repo
  creates:  [{ qbId, name, brand, category, subcategory, description }]  drafts Claude decided on
*/
const buildPlan = ({ qbItems, catalog, mapping, creates, date, runId }) => {
  const products = new Map(catalog.map((p) => [p.id, p]));
  const qbById = new Map(qbItems.map((i) => [i.id, i]));
  const linkedProducts = new Map(); // productId -> qbIds
  Object.keys(mapping).forEach((qbId) => {
    const target = mapping[qbId];
    if (target && target !== 'ignore' && qbById.has(qbId)) {
      linkedProducts.set(target, (linkedProducts.get(target) || []).concat(qbId));
    }
  });

  const updates = [];
  const notes = [];

  linkedProducts.forEach((qbIds, productId) => {
    const product = products.get(productId);
    if (!product) {
      notes.push({ type: 'missing-product', qbIds, productId, text: 'Linked website product no longer exists.' });
      return;
    }
    if (qbIds.length > 1) {
      notes.push({ type: 'many-to-one', qbIds, productId, text: 'Several QuickBooks items point at "' + product.name + '"; skipped until only one does.' });
      return;
    }
    const item = qbById.get(qbIds[0]);
    const set = {};
    const from = {};
    const stock = wholeStock(item.qty);
    if (stock !== product.stock) {
      set.stock = stock;
      from.stock = product.stock;
    }
    if (item.price === null || item.price <= 0) {
      notes.push({ type: 'no-qb-price', qbId: item.id, productId, text: 'QuickBooks has no sales price for "' + item.fullName + '"; website price left as is.' });
    } else if (money(item.price) !== product.price) {
      set.price = money(item.price);
      from.price = product.price;
    }
    if (Object.keys(set).length) {
      updates.push({ productId, qbId: item.id, name: product.name, from, set });
    }
  });

  const plannedCreates = (creates || [])
    .filter((c) => qbById.has(c.qbId))
    .map((c) => {
      const item = qbById.get(c.qbId);
      return {
        qbId: c.qbId,
        name: String(c.name || item.name || item.fullName).trim(),
        brand: String(c.brand || '').trim(),
        category: String(c.category || '').trim(),
        subcategory: String(c.subcategory || '').trim(),
        description: String(c.description || item.description || '').trim(),
        price: item.price === null ? 0 : money(item.price),
        stock: wholeStock(item.qty)
      };
    });

  const decided = new Set(Object.keys(mapping).concat(plannedCreates.map((c) => c.qbId)));
  const unmatchedQb = qbItems.filter((i) => !decided.has(i.id)).map((i) => ({ id: i.id, fullName: i.fullName, sku: i.sku, price: i.price, qty: i.qty }));
  const unlinkedProducts = catalog.filter((p) => !linkedProducts.has(p.id)).map((p) => ({ id: p.id, name: p.name, published: p.published }));

  return { date, runId, createdAt: new Date().toISOString(), updates, creates: plannedCreates, notes, unmatchedQb, unlinkedProducts };
};

/*
  Safety checks before anything is written. Returns what may be applied and what is held.
  Run by Claude when writing the plan (so the report is honest) and again on the PC.
*/
const checkPlan = (plan, { date, runId, qbCount, previousQbCount, linkedCount }) => {
  const held = [];
  const stop = (reason) => ({ ok: false, reason, updates: [], creates: [], held });

  if (plan.date !== date) return stop('The change list is for ' + plan.date + ', not today (' + date + ').');
  if (runId && plan.runId !== runId) return stop("The change list wasn't made from this morning's QuickBooks export.");
  if (previousQbCount && qbCount < previousQbCount * LIMITS.minQbItemsRatio) {
    return stop('QuickBooks returned ' + qbCount + ' items, far fewer than last time (' + previousQbCount + ').');
  }
  if (linkedCount >= LIMITS.minLinkedForShareCheck && plan.updates.length > linkedCount * LIMITS.maxShareChanged) {
    return stop(plan.updates.length + ' of ' + linkedCount + ' linked products would change at once. That looks wrong, so nothing was applied.');
  }

  const updates = [];
  plan.updates.forEach((u) => {
    const set = Object.assign({}, u.set);
    const from = Object.assign({}, u.from);
    if (set.stock !== undefined && !(Number.isInteger(set.stock) && set.stock >= 0)) {
      held.push({ name: u.name, productId: u.productId, reason: 'Odd stock value: ' + set.stock });
      delete set.stock;
      delete from.stock;
    }
    if (set.price !== undefined) {
      const old = Number(from.price);
      const bad = !(set.price > 0);
      const jump = old > 0 && Math.abs(set.price - old) / old > LIMITS.maxPriceChange;
      if (bad || jump) {
        held.push({
          name: u.name,
          productId: u.productId,
          reason: bad ? 'Price would be ' + set.price : 'Price ' + old + ' → ' + set.price + ' is a big jump. If QuickBooks is right, set the same price in the admin app.'
        });
        delete set.price;
        delete from.price;
      }
    }
    if (Object.keys(set).length) updates.push(Object.assign({}, u, { set, from }));
  });

  const creates = [];
  plan.creates.forEach((c) => {
    const missing = ['name', 'brand', 'category'].filter((k) => !c[k]);
    if (missing.length) held.push({ name: c.name || c.qbId, reason: 'New item is missing ' + missing.join(', ') + '.' });
    else if (!(c.price > 0)) held.push({ name: c.name, reason: 'New item has no sales price in QuickBooks.' });
    else if (creates.length >= LIMITS.maxCreatesPerDay) held.push({ name: c.name, reason: 'Daily limit of ' + LIMITS.maxCreatesPerDay + ' new items reached; it will come tomorrow.' });
    else creates.push(c);
  });

  return { ok: true, updates, creates, held };
};

// Simple name similarity to help Claude link QuickBooks items to website products.
const tokens = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .split(' ')
    .filter((t) => t.length > 1);

const suggest = (qbItems, catalog, mapping, limit) => {
  const taken = new Set(Object.keys(mapping).map((k) => mapping[k]));
  const prepared = catalog.map((p) => ({ p, t: new Set(tokens(p.name + ' ' + p.brand)) }));
  return qbItems
    .filter((i) => !mapping[i.id])
    .map((i) => {
      const t = new Set(tokens(i.fullName + ' ' + i.sku + ' ' + i.description));
      const scored = prepared
        .map(({ p, t: pt }) => {
          let common = 0;
          t.forEach((x) => {
            if (pt.has(x)) common += /\d/.test(x) ? 2 : 1; // model numbers count double
          });
          return { id: p.id, name: p.name, price: p.price, alreadyLinked: taken.has(p.id), score: common / Math.max(1, Math.min(t.size, pt.size)) };
        })
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit || 3)
        .map((s) => Object.assign(s, { score: Math.round(s.score * 100) / 100 }));
      return { qb: { id: i.id, fullName: i.fullName, sku: i.sku, description: i.description, price: i.price, qty: i.qty }, candidates: scored };
    });
};

module.exports = { LIMITS, buildPlan, checkPlan, suggest, wholeStock };
