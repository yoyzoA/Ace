// Tests for the site's own visit counter. No database or internet needed.
// Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePath, sourceFromReferrer, deviceFromUserAgent, isBot, shopDay } = require('../utils/visits');
const { countersFor } = require('../controllers/visitController');

const PHONE_UA =
  'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

test('only real site pages are counted by name; anything else is "/other"', () => {
  assert.equal(normalizePath('/'), '/');
  assert.equal(normalizePath('/products?category=Gaming'), '/products');
  assert.equal(normalizePath('/second-hand/'), '/second-hand');
  assert.equal(normalizePath('/products/6759AA000000000000A1B2C3'), '/products/6759aa000000000000a1b2c3');
  assert.equal(normalizePath('/order-success/6759aa000000000000a1b2c3'), '/order-success');
  assert.equal(normalizePath('/wp-admin'), '/other');
  assert.equal(normalizePath('https://evil.example/'), '/other');
  assert.equal(normalizePath(`/${'a'.repeat(300)}`), '/other');
  assert.equal(normalizePath(undefined), '/other');
});

test('visit sources come from the linking site', () => {
  assert.equal(sourceFromReferrer(''), 'Direct');
  assert.equal(sourceFromReferrer('https://www.google.com/'), 'Google');
  assert.equal(sourceFromReferrer('https://www.google.com.lb/'), 'Google');
  assert.equal(sourceFromReferrer('https://l.instagram.com/'), 'Instagram');
  assert.equal(sourceFromReferrer('https://m.facebook.com/'), 'Facebook');
  assert.equal(sourceFromReferrer('https://acecomputerslb.com/products'), 'Direct');
  assert.equal(sourceFromReferrer('https://someblog.example/post'), 'Other sites');
  assert.equal(sourceFromReferrer('not a url'), 'Direct');
});

test('devices and bots', () => {
  assert.equal(deviceFromUserAgent(PHONE_UA), 'Phone');
  assert.equal(deviceFromUserAgent(PC_UA), 'Computer');
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'Tablet');
  assert.equal(isBot(PHONE_UA), false);
  assert.equal(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(isBot('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0 Safari/537.36'), true);
  assert.equal(isBot(''), true);
});

test('the first page of a visit also counts the visit, its source and device', () => {
  const first = countersFor({ path: '/', first: true, referrer: 'https://www.google.com/' }, PHONE_UA);
  assert.deepEqual(first, [
    { kind: 'total', key: 'views' },
    { kind: 'path', key: '/' },
    { kind: 'total', key: 'visits' },
    { kind: 'source', key: 'Google' },
    { kind: 'device', key: 'Phone' }
  ]);
  const later = countersFor({ path: '/cart', first: false }, PHONE_UA);
  assert.deepEqual(later, [
    { kind: 'total', key: 'views' },
    { kind: 'path', key: '/cart' }
  ]);
});

test('days are counted in Beirut time', () => {
  // 23:30 UTC on 11 Dec is already 12 Dec in Beirut (UTC+2).
  assert.equal(shopDay(new Date('2026-12-11T23:30:00Z')), '2026-12-12');
  assert.equal(shopDay(new Date('2026-12-12T10:00:00Z')), '2026-12-12');
});

test('made-up product addresses count as "other", real ones by product', () => {
  const real = 'a'.repeat(24);
  const known = (id) => id === real;
  const path = (p) => countersFor({ path: p, first: false }, PC_UA, known).find((c) => c.kind === 'path').key;
  assert.equal(path(`/products/${real}`), `/products/${real}`);
  assert.equal(path(`/products/${'b'.repeat(24)}`), '/other');
  assert.equal(path('/cart'), '/cart');
});
