// Sends phone alerts through Firebase Cloud Messaging (FCM), with no extra packages.
// Needs a Firebase service account key in the Elastic Beanstalk environment properties
// (see loadServiceAccount below). Without it, alerts are off and orders work as before.
const crypto = require('crypto');
const Device = require('../models/Device');
const { passwordVersion, setupProblem } = require('../mobile/auth');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

let cachedAccount;
let cachedToken = { value: null, expiresAt: 0 };

// The key can be given whole (FIREBASE_SERVICE_ACCOUNT: the JSON file, or base64 of it), or as three
// separate properties, which is easier in Elastic Beanstalk because its settings have a size limit:
// FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY (copied from the key file).
const loadServiceAccount = (raw = process.env.FIREBASE_SERVICE_ACCOUNT, env = process.env) => {
  let account;
  if (raw) {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    account = JSON.parse(text);
  } else if (env.FIREBASE_PRIVATE_KEY) {
    account = {
      project_id: env.FIREBASE_PROJECT_ID,
      client_email: env.FIREBASE_CLIENT_EMAIL,
      private_key: env.FIREBASE_PRIVATE_KEY
    };
  } else {
    return null;
  }
  if (!account.client_email || !account.private_key || !account.project_id) {
    throw new Error('The Firebase key is missing its project id, client email or private key.');
  }
  // Pasting into a settings box sometimes turns the key's line breaks into the two characters \n.
  account.private_key = account.private_key.replace(/\\n/g, '\n');
  return account;
};

const getAccount = () => {
  if (cachedAccount === undefined) {
    try {
      cachedAccount = loadServiceAccount();
    } catch (error) {
      console.error('Phone alerts are off:', error.message);
      cachedAccount = null;
    }
  }
  return cachedAccount;
};

const isConfigured = () => Boolean(getAccount());

const base64url = (input) => Buffer.from(input).toString('base64url');

const getAccessToken = async (account) => {
  if (cachedToken.value && Date.now() < cachedToken.expiresAt - 60_000) return cachedToken.value;

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })
  );
  const signature = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), account.private_key).toString('base64url');

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`
    })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) {
    throw new Error(`Google sign-in for alerts failed (${response.status}).`);
  }
  cachedToken = { value: payload.access_token, expiresAt: Date.now() + (payload.expires_in || 3600) * 1000 };
  return cachedToken.value;
};

// FCM says the app was removed or the token is no longer valid: stop sending to it.
const isDeadToken = (status, body) =>
  status === 404 || /UNREGISTERED|registration-token-not-registered/i.test(JSON.stringify(body || {}));

const sendToDevice = async (account, accessToken, token, { title, body, data }) => {
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data,
        android: {
          priority: 'HIGH',
          // Private: hidden on the lock screen when the phone is set to hide sensitive alerts.
          notification: { channel_id: 'orders', sound: 'default', visibility: 'PRIVATE' }
        }
      }
    })
  });
  if (response.ok) return 'sent';
  const payload = await response.json().catch(() => ({}));
  return isDeadToken(response.status, payload) ? 'dead' : 'failed';
};

const sendToAllDevices = async (message) => {
  const account = getAccount();
  if (!account) return { sent: 0, skipped: true };

  // Only phones with a current sign-in: changing MOBILE_ADMIN_PASSWORD stops alerts to old phones.
  if (setupProblem()) return { sent: 0, skipped: true };
  const devices = await Device.find({
    sessionVersion: passwordVersion(),
    sessionExpiresAt: { $gt: new Date() }
  }).lean();
  if (!devices.length) return { sent: 0 };

  const accessToken = await getAccessToken(account);
  const results = await Promise.all(
    devices.map((device) =>
      sendToDevice(account, accessToken, device.token, message).catch(() => 'failed')
    )
  );

  const dead = devices.filter((_, i) => results[i] === 'dead').map((device) => device.token);
  if (dead.length) await Device.deleteMany({ token: { $in: dead } });

  return { sent: results.filter((r) => r === 'sent').length, removed: dead.length };
};

const money = (value) => `$${Number(value || 0).toFixed(2).replace(/\.00$/, '')}`;
const PAYMENT_LABELS = { COD: 'Cash', WHISH: 'Whish' };

// The words on the lock screen. Kept free of the customer's phone and address.
const newOrderMessage = (order) => {
  const items = order.items || [];
  const units = items.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const first = items[0]?.name || 'an item';
  const rest = items.length > 1 ? ` and ${items.length - 1} more` : '';
  // No customer details: the alert can show on a locked phone, and the customer's own text
  // (their name) must not reach the screen where it could pass for a message from the shop.
  return {
    title: `New order: ${money(order.total)}`,
    body: `${first}${rest} (${units} ${units === 1 ? 'item' : 'items'}), ${
      PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod
    }`,
    data: { type: 'order', orderId: String(order._id || order.id || '') }
  };
};

// Called after an order is saved. Never throws: a failed alert must not affect the customer.
const notifyNewOrder = async (order) => {
  try {
    if (!isConfigured()) return;
    await sendToAllDevices(newOrderMessage(order));
  } catch (error) {
    console.error('Could not send the new order alert:', error.message);
  }
};

module.exports = {
  isConfigured,
  loadServiceAccount,
  newOrderMessage,
  notifyNewOrder,
  sendToAllDevices,
  _reset: () => {
    cachedAccount = undefined;
    cachedToken = { value: null, expiresAt: 0 };
  }
};
