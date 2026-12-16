// Product pages for Google (scripts/generate-product-pages.mjs) and the Product
// structured data shared with the website. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderProductPage } from '../scripts/lib/productPage.mjs';
import { isProductId } from '../scripts/lib/catalog.mjs';
import { productMetaDescription, productSchema } from '../src/utils/productSeo.js';

const SITE = 'https://acecomputerslb.com';
const shell = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const product = {
  id: '6b197d061e33f572c1024575',
  name: 'Sample Console (PS5)',
  price: 500,
  salePrice: 450,
  inStock: true,
  brand: 'Sony',
  category: 'Gaming',
  condition: 'new',
  description: 'A sample console for tests.',
  specs: [{ label: 'Storage', value: '1 TB' }],
  images: ['https://acecomputerslb.com/uploads/products/2026-12/sample.webp']
};

const schemaFrom = (html) => {
  const match = html.match(/<script type="application\/ld\+json" data-page-schema="true">([\s\S]*?)<\/script>/);
  assert.ok(match, 'product structured data is in the page');
  return JSON.parse(match[1]);
};

test('a product page has its own title, description, address and picture', () => {
  const html = renderProductPage(shell, product, SITE);
  assert.match(html, /<title>Sample Console \(PS5\) \| ACE Computers SARL<\/title>/);
  assert.match(html, /<meta name="description" content="A sample console for tests\." \/>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/acecomputerslb\.com\/products\/6b197d061e33f572c1024575" \/>/);
  assert.match(html, /<meta property="og:type" content="product" \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/acecomputerslb\.com\/uploads\/products\/2026-12\/sample\.webp" \/>/);
  assert.match(html, /<h1 class="text-2xl font-semibold text-ink">Sample Console \(PS5\)<\/h1>/);
  assert.match(html, /Price: \$450\.00/);
  assert.match(html, /<li>Storage: 1 TB<\/li>/);
  // still the normal website: the app's root and script are untouched
  assert.match(html, /<div id="root"><\/div>/);
  assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
});

test('structured data uses the sale price, USD and stock state', () => {
  const schema = schemaFrom(renderProductPage(shell, product, SITE));
  assert.equal(schema['@type'], 'Product');
  assert.equal(schema.brand.name, 'Sony');
  assert.equal(schema.offers.price, '450.00');
  assert.equal(schema.offers.priceCurrency, 'USD');
  assert.equal(schema.offers.availability, 'https://schema.org/InStock');
  assert.equal(schema.itemCondition, 'https://schema.org/NewCondition');
});

test('used and out-of-stock products say so', () => {
  const schema = productSchema({ ...product, salePrice: null, condition: 'used', inStock: false }, SITE);
  assert.equal(schema.offers.price, '500.00');
  assert.equal(schema.offers.availability, 'https://schema.org/OutOfStock');
  assert.equal(schema.itemCondition, 'https://schema.org/UsedCondition');
});

test('text from the catalog cannot break out of the page', () => {
  const html = renderProductPage(
    shell,
    { ...product, name: 'Bad </script><script>alert(1)</script>', description: '<img src=x onerror=alert(1)>' },
    SITE
  );
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.equal(schemaFrom(html).name, 'Bad </script><script>alert(1)</script>');
});

test('long descriptions are cut at a word for search results', () => {
  const text = productMetaDescription({ description: 'word '.repeat(100) });
  assert.ok(text.length <= 155, String(text.length));
  assert.ok(text.endsWith('word…'));
});

test('only real product ids become folders', () => {
  assert.equal(isProductId('6b197d061e33f572c1024575'), true);
  assert.equal(isProductId('../../etc'), false);
  assert.equal(isProductId(''), false);
});
