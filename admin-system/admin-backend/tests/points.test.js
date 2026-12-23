// ACE points rules (lib/points.js). Pure functions, no database.
// Run: npm test   (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const { RULES, phoneKey, pointsEarnedFor, pointsToUse, discountFor, expiresAt, isExpired } = require('../lib/points');

test('the rules are the ones chosen for the shop', () => {
  assert.deepEqual({ ...RULES }, { pointsPerDollar: 1, pointsPerDollarOff: 100, minToSpend: 500, expiryMonths: 12 });
});

test('every way of typing a Lebanese number gives the same key', () => {
  const key = '96176747949';
  ['76747949', '76 747 949', '+961 76 747 949', '0096176747949', '961 76 747 949', '+961 076 747 949'].forEach((typed) =>
    assert.equal(phoneKey(typed), key, typed)
  );
  assert.equal(phoneKey('03 123 456'), '9613123456');
  assert.equal(phoneKey('3123456'), '9613123456');
  assert.equal(phoneKey('+961 3 123 456'), '9613123456');
});

test('numbers from other countries keep their own code', () => {
  assert.equal(phoneKey('+33 6 12 34 56 78'), '33612345678');
  assert.equal(phoneKey('0033612345678'), '33612345678');
  assert.equal(phoneKey(''), '');
  assert.equal(phoneKey('abc'), '');
});

test('points are earned on whole dollars paid for items, after any points discount', () => {
  assert.equal(pointsEarnedFor({ subtotal: 249.99, deliveryFee: 5 }), 249);
  assert.equal(pointsEarnedFor({ subtotal: 120, pointsDiscount: 20 }), 100);
  assert.equal(pointsEarnedFor({ subtotal: 0.5 }), 0);
  assert.equal(pointsEarnedFor({ subtotal: 10, pointsDiscount: 50 }), 0);
});

test('points are spent in whole dollars, from 500, never more than the items cost', () => {
  assert.equal(pointsToUse(499, 100), 0);
  assert.equal(pointsToUse(500, 100), 500);
  assert.equal(pointsToUse(1250, 100), 1200);
  assert.equal(pointsToUse(5000, 30.5), 3000);
  assert.equal(pointsToUse(5000, 0), 0);
  assert.equal(discountFor(1200), 12);
});

test('points expire 12 months after the last completed order, unless held by a pending order', () => {
  const last = new Date('2025-12-01T10:00:00Z');
  assert.equal(expiresAt(last).toISOString(), '2026-12-01T10:00:00.000Z');
  assert.equal(expiresAt(null), null);
  assert.equal(isExpired({ balance: 800, held: 0, lastEarnedAt: last }, new Date('2026-11-30T00:00:00Z')), false);
  assert.equal(isExpired({ balance: 800, held: 0, lastEarnedAt: last }, new Date('2026-12-02T00:00:00Z')), true);
  assert.equal(isExpired({ balance: 800, held: 500, lastEarnedAt: last }, new Date('2026-12-02T00:00:00Z')), false);
  assert.equal(isExpired({ balance: 0, held: 0, lastEarnedAt: last }, new Date('2027-12-02T00:00:00Z')), false);
});
