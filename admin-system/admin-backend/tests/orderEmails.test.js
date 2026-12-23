// Customer emails sent from ACE Admin when an order changes. No real mail is sent:
// the SES transport is replaced with one that records messages.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildOrderEmail, sendOrderEmail, setTransport } = require('../services/orderEmails');

const order = (fields = {}) => ({
  _id: '64b7f0c2e4b0a1b2c3abc123',
  customer: { name: 'Rita Khoury', phone: '+961 70 000 000', email: 'rita@example.com', location: '' },
  items: [{ name: 'JBL Flip 6', price: 99, quantity: 2 }],
  subtotal: 198,
  deliveryMethod: 'pickup',
  deliveryFee: 0,
  total: 198,
  paymentMethod: 'COD',
  ...fields
});

let sent = [];
const configure = () => {
  process.env.SES_ACCESS_KEY_ID = 'AKIATESTTESTTEST';
  process.env.SES_SECRET_ACCESS_KEY = 'secret';
  process.env.MAIL_FROM = 'orders@example.com';
};
test.beforeEach(() => {
  sent = [];
  setTransport(async (message) => {
    sent.push(message);
  });
  configure();
});

test('the ready email names the order, the store address and the total', () => {
  const email = buildOrderEmail(order(), 'ready');
  assert.match(email.subject, /#ABC123 is ready for pickup/);
  assert.match(email.text, /Hello Rita,/);
  assert.match(email.text, /Hadadi Street, Batroun/);
  assert.match(email.text, /2 x JBL Flip 6: \$198/);
  assert.match(email.text, /Total: \$198 \(cash\)/);
});

test('delivery orders get no ready-for-pickup email', () => {
  assert.equal(buildOrderEmail(order({ deliveryMethod: 'delivery' }), 'ready'), null);
});

test('done and cancelled emails match how the order was handled', () => {
  assert.match(buildOrderEmail(order(), 'Completed').subject, /Thanks for picking up/);
  assert.match(buildOrderEmail(order({ deliveryMethod: 'delivery' }), 'Completed').subject, /has been delivered/);
  assert.match(buildOrderEmail(order(), 'Cancelled').subject, /has been cancelled/);
});

test('an email goes to the customer when everything is set up', async () => {
  const result = await sendOrderEmail(order(), 'ready');
  assert.deepEqual(result, { sent: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'rita@example.com');
});

test('nothing is sent without a customer address', async () => {
  const result = await sendOrderEmail(order({ customer: { name: 'Rita', phone: '1', email: '' } }), 'ready');
  assert.equal(result.reason, 'no-address');
  assert.equal(sent.length, 0);
});

test('nothing is sent until email is set up on the shop PC', async () => {
  delete process.env.MAIL_FROM;
  const result = await sendOrderEmail(order(), 'Completed');
  assert.equal(result.reason, 'not-set-up');
  assert.equal(sent.length, 0);
});

test('a sending error is reported, not thrown', async () => {
  setTransport(async () => {
    throw new Error('Email address is not verified.');
  });
  const original = console.error;
  console.error = () => {};
  try {
    const result = await sendOrderEmail(order(), 'Cancelled');
    assert.equal(result.sent, false);
    assert.equal(result.reason, 'failed');
    assert.match(result.message, /not verified/);
  } finally {
    console.error = original;
  }
});
