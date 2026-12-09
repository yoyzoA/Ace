// Sale price rules used by the website (cards, product page, cart, checkout, filters).
// Run: npm test   (node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { discountPercent, getPrice, isOnSale } from '../src/utils/pricing.js';

test('a valid sale is used everywhere a price is shown or added up', () => {
  const p = { price: 129, salePrice: 99 };
  assert.equal(isOnSale(p), true);
  assert.equal(getPrice(p), 99);
  assert.equal(discountPercent(p), 23);
});

test('no sale, a zero sale, or a sale not below the price falls back to the normal price', () => {
  for (const salePrice of [undefined, null, 0, 129, 150, 'abc']) {
    const p = { price: 129, salePrice };
    assert.equal(isOnSale(p), false, String(salePrice));
    assert.equal(getPrice(p), 129, String(salePrice));
    assert.equal(discountPercent(p), 0, String(salePrice));
  }
});

test('cart total with sale and normal items matches what the server charges', () => {
  const cart = [
    { product: { price: 60, salePrice: 45 }, quantity: 3 },
    { product: { price: 8, salePrice: null }, quantity: 2 }
  ];
  const subtotal = cart.reduce((sum, { product, quantity }) => sum + getPrice(product) * quantity, 0);
  assert.equal(subtotal, 3 * 45 + 2 * 8);
});
