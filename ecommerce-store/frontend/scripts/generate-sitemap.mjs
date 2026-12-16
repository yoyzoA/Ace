// Generates a full sitemap.xml (static pages + every product) into dist/,
// overwriting the minimal one copied from public/. This runs on every build
// (fast, no headless browser) so real search engines can discover and index
// the whole catalog even though it isn't individually prerendered.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchCatalog, SITE_URL } from './lib/catalog.mjs';

const DIST_DIR = path.resolve('dist');

const STATIC_ROUTES = [
  { loc: '/', priority: '1.0' },
  { loc: '/products', priority: '0.9' },
  { loc: '/christmas', priority: '0.8' },
  { loc: '/second-hand', priority: '0.7' },
  { loc: '/promotions', priority: '0.8' },
  { loc: '/about', priority: '0.6' },
  { loc: '/faq', priority: '0.5' },
  { loc: '/contact', priority: '0.7' },
  { loc: '/privacy-policy', priority: '0.3' }
];

const escapeXml = (value) =>
  String(value).replace(/[<>&'"]/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      default:
        return '&quot;';
    }
  });

// Google uses <lastmod> to decide what to re-read first. Date only (YYYY-MM-DD).
const lastmodOf = (product) => {
  const date = new Date(product.updatedAt || product.createdAt || '');
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
};

async function main() {
  let products = [];
  try {
    products = await fetchCatalog();
  } catch (error) {
    console.warn('[sitemap] Could not fetch products, sitemap will only include static pages.');
    console.warn(error?.message || error);
  }

  const urls = [
    ...STATIC_ROUTES.map(
      ({ loc, priority }) =>
        `  <url>\n    <loc>${escapeXml(SITE_URL + loc)}</loc>\n    <priority>${priority}</priority>\n  </url>`
    ),
    ...products.map((product) => {
      const lastmod = lastmodOf(product);
      return `  <url>\n    <loc>${escapeXml(`${SITE_URL}/products/${product.id}`)}</loc>\n${
        lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : ''
      }    <priority>0.6</priority>\n  </url>`;
    })
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;

  await writeFile(path.join(DIST_DIR, 'sitemap.xml'), xml);
  console.log(`[sitemap] Wrote sitemap.xml with ${urls.length} URL(s) (${products.length} products).`);
}

main().catch((error) => {
  console.warn('[sitemap] Skipped: sitemap generation failed.');
  console.warn(error?.message || error);
});
