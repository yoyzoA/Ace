// Tests for the visit counter and the phone alert for new orders. No database or internet needed.
// Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { normalizePath, sourceFromReferrer, deviceFromUserAgent, isBot, shopDay } = require('../utils/visits');
const { countersFor } = require('../controllers/visitController');
const push = require('../services/push');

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

test('the new-order alert names the order but no customer details', () => {
  const message = push.newOrderMessage({
    _id: 'abc123',
    total: 212,
    paymentMethod: 'COD',
    customer: { name: 'Rami Khoury', phone: '76 123 456', location: 'Batroun' },
    items: [
      { name: 'JBL Flip 6', quantity: 1 },
      { name: 'Logitech G305', quantity: 2 }
    ]
  });
  assert.equal(message.title, 'New order: $212');
  assert.equal(message.body, 'JBL Flip 6 and 1 more (3 items), Cash');
  assert.deepEqual(message.data, { type: 'order', orderId: 'abc123' });
  assert.ok(!JSON.stringify(message).includes('76 123 456'));
  assert.ok(!JSON.stringify(message).includes('Batroun'));
  assert.ok(!JSON.stringify(message).includes('Rami'));
});

test('made-up product addresses count as "other", real ones by product', () => {
  const real = 'a'.repeat(24);
  const known = (id) => id === real;
  const path = (p) => countersFor({ path: p, first: false }, PC_UA, known).find((c) => c.kind === 'path').key;
  assert.equal(path(`/products/${real}`), `/products/${real}`);
  assert.equal(path(`/products/${'b'.repeat(24)}`), '/other');
  assert.equal(path('/cart'), '/cart');
});

test('the Firebase key is read from JSON or base64, and alerts stay off without it', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const account = { project_id: 'ace-admin', client_email: 'alerts@ace-admin.iam.gserviceaccount.com', private_key: pem };

  const fromJson = push.loadServiceAccount(JSON.stringify({ ...account, private_key: pem.replace(/\n/g, '\\n') }));
  assert.equal(fromJson.private_key, pem);
  const fromBase64 = push.loadServiceAccount(Buffer.from(JSON.stringify(account)).toString('base64'));
  assert.equal(fromBase64.client_email, account.client_email);
  assert.throws(() => push.loadServiceAccount('{"project_id":"x"}'), /missing/);
  const fromThree = push.loadServiceAccount(undefined, {
    FIREBASE_PROJECT_ID: 'ace-admin',
    FIREBASE_CLIENT_EMAIL: account.client_email,
    FIREBASE_PRIVATE_KEY: pem.replace(/\n/g, '\\n')
  });
  assert.equal(fromThree.private_key, pem);
  assert.equal(push.loadServiceAccount(undefined, {}), null);

  delete process.env.FIREBASE_SERVICE_ACCOUNT;
  push._reset();
  assert.equal(push.isConfigured(), false);
  // Without the key, an order still goes through and nothing is sent.
  await push.notifyNewOrder({ total: 10, items: [] });
});

test('alerts sign in to Google and send one message per phone, dropping phones that removed the app', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
    project_id: 'ace-admin',
    client_email: 'alerts@ace-admin.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
  });
  push._reset();
  process.env.MOBILE_ADMIN_PASSWORD = 'a-long-test-password';
  process.env.MOBILE_SESSION_SECRET = 's'.repeat(40);
  const { passwordVersion } = require('../mobile/auth');

  const Device = require('../models/Device');
  let deleted = null;
  let asked = null;
  Device.find = (filter) => {
    asked = filter;
    return { lean: async () => [{ token: 'phone-1' }, { token: 'phone-gone' }] };
  };
  Device.deleteMany = async (filter) => {
    deleted = filter;
  };

  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith('https://oauth2.googleapis.com/')) {
      const assertion = new URLSearchParams(options.body.toString()).get('assertion');
      const [h, c, s] = assertion.split('.');
      assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url')));
      const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging');
      return new Response(JSON.stringify({ access_token: 'google-token', expires_in: 3600 }), { status: 200 });
    }
    const body = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, 'Bearer google-token');
    assert.equal(body.message.android.notification.channel_id, 'orders');
    assert.equal(body.message.android.notification.visibility, 'PRIVATE');
    if (body.message.token === 'phone-gone') {
      return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    const result = await push.sendToAllDevices({ title: 't', body: 'b', data: { type: 'order', orderId: '1' } });
    assert.deepEqual(result, { sent: 1, removed: 1 });
    assert.deepEqual(deleted, { token: { $in: ['phone-gone'] } });
    assert.ok(calls[1].url.endsWith('/v1/projects/ace-admin/messages:send'));
    // Only phones signed in with the current password, whose sign-in hasn't ended.
    assert.equal(asked.sessionVersion, passwordVersion());
    assert.ok(asked.sessionExpiresAt.$gt instanceof Date);

    // Without the phone sign-in set up on the server, no phone gets alerts.
    delete process.env.MOBILE_SESSION_SECRET;
    calls.length = 0;
    assert.deepEqual(await push.sendToAllDevices({ title: 't', body: 'b', data: {} }), { sent: 0, skipped: true });
    assert.equal(calls.length, 0);
  } finally {
    global.fetch = realFetch;
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    delete process.env.MOBILE_ADMIN_PASSWORD;
    delete process.env.MOBILE_SESSION_SECRET;
    push._reset();
  }
});
