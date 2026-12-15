// The admin server saves orders when their status changes (order.save()), so its copy of the
// Order schema must accept every order the website can create, pickup orders included.
// Run: npm test   (node --test, no database needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const Order = require('../models/Order');

const base = {
  customer: { name: 'Test', phone: '+961 70 000 000', location: 'Batroun' },
  items: [],
  subtotal: 20,
  deliveryFee: 5,
  total: 25
};

test('a pickup order with no location passes validation', async () => {
  const order = new Order({
    ...base,
    customer: { name: 'Test', phone: '+961 70 000 000', location: '' },
    deliveryMethod: 'pickup',
    deliveryFee: 0,
    total: 20,
    status: 'Completed'
  });
  await order.validate();
  assert.equal(order.deliveryMethod, 'pickup');
});

test('an order saved before pickup existed reads as delivery', async () => {
  const order = new Order(base);
  await order.validate();
  assert.equal(order.deliveryMethod, 'delivery');
});

test('an unknown method is refused', async () => {
  const order = new Order({ ...base, deliveryMethod: 'drone' });
  await assert.rejects(order.validate());
});
