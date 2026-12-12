// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { whatsappNumber, pageName, orderNumber, itemCount, paymentLabel } from '../src/lib/format.js';

test('WhatsApp numbers get the Lebanese country code when it is missing', () => {
  assert.equal(whatsappNumber('76 123 456'), '96176123456');
  assert.equal(whatsappNumber('03 987 654'), '9613987654');
  assert.equal(whatsappNumber('+961 3 987 654'), '9613987654');
  assert.equal(whatsappNumber(''), '');
});

test('website pages get friendly names', () => {
  assert.equal(pageName({ path: '/' }), 'Home page');
  assert.equal(pageName({ path: '/second-hand' }), 'Second-hand');
  assert.equal(pageName({ path: '/products/abc', name: 'Minecraft (PS5)' }), 'Minecraft (PS5)');
  assert.equal(pageName({ path: '/products/abc' }), '/products/abc');
});

test('order helpers', () => {
  const order = { _id: '6759aa000000000000a1b2c3', items: [{ quantity: 2 }, { quantity: 1 }], paymentMethod: 'WHISH' };
  assert.equal(orderNumber(order), '#A1B2C3');
  assert.equal(itemCount(order), 3);
  assert.equal(paymentLabel(order), 'Whish');
  assert.equal(paymentLabel({ paymentMethod: 'COD' }), 'Cash');
});
