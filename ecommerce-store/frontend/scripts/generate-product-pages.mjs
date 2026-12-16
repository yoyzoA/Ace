// Writes dist/products/<id>/index.html for every product the store shows, so each
// product address answers with its own title, description, photo and price for Google,
// link previews and anything that doesn't run JavaScript. Fast (no headless browser).
// The CloudFront function in deployment/cloudfront-functions/spa-clean-urls.js serves
// /products/<id> from that file.
//
// Like the sitemap, this never fails the build: on any error the site still works as
// before, client-rendered.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchCatalog, SITE_URL } from './lib/catalog.mjs';
import { renderProductPage } from './lib/productPage.mjs';

const DIST_DIR = path.resolve('dist');

async function main() {
  // Only for builds of the real site (the deploy sets both). Local and sample-data builds
  // skip it, so they don't fill dist/ with a thousand files.
  if (!process.env.VITE_API_BASE_URL || process.env.VITE_USE_MOCK_DATA === 'true') {
    console.log('[product-pages] Skipped: not a live-data build (VITE_API_BASE_URL not set).');
    return;
  }

  const shell = await readFile(path.join(DIST_DIR, 'index.html'), 'utf8');
  const products = await fetchCatalog();

  let written = 0;
  for (const product of products) {
    try {
      const html = renderProductPage(shell, product, SITE_URL);
      const dir = path.join(DIST_DIR, 'products', product.id);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'index.html'), html);
      written += 1;
    } catch (error) {
      console.warn(`[product-pages] Skipped ${product.id}: ${error?.message || error}`);
    }
  }

  console.log(`[product-pages] Wrote ${written} product page(s) into dist/products/.`);
}

main().catch((error) => {
  console.warn('[product-pages] Skipped: could not write product pages.');
  console.warn(error?.message || error);
});
