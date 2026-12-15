// Builds the static HTML for one product page from the built site's index.html.
// The page is the normal website (same scripts, it loads and works as usual) with the
// product's own title, description, link, share picture and Product structured data in
// <head>, and the product's details as plain text for anything that doesn't run JavaScript.
import { getPrice } from '../../src/utils/pricing.js';
import { productImageUrls, productMetaDescription, productSchema } from '../../src/utils/productSeo.js';

const STORE_NAME = 'ACE Computers SARL';

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

// JSON inside <script> must never contain "</script>" or similar.
const safeJson = (value) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

const replaceOrFail = (html, pattern, replacement, label) => {
  if (!pattern.test(html)) {
    throw new Error(`index.html has no ${label}`);
  }
  return html.replace(pattern, () => replacement);
};

const setMetaName = (html, name, content) =>
  replaceOrFail(
    html,
    new RegExp(`<meta\\s+name="${name}"\\s+content="[^"]*"\\s*/?>`),
    `<meta name="${name}" content="${escapeHtml(content)}" />`,
    `meta ${name}`
  );

const setMetaProperty = (html, property, content) =>
  replaceOrFail(
    html,
    new RegExp(`<meta\\s+property="${property}"\\s+content="[^"]*"\\s*/?>`),
    `<meta property="${property}" content="${escapeHtml(content)}" />`,
    `meta ${property}`
  );

const formatUsd = (value) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);

export function renderProductPage(shellHtml, product, siteUrl) {
  const url = `${siteUrl}/products/${product.id}`;
  const title = `${product.name} | ${STORE_NAME}`;
  const description = productMetaDescription(product);
  const image = productImageUrls(product, siteUrl)[0] || `${siteUrl}/ace-logo.png`;
  const price = getPrice(product);
  const inStock = typeof product.inStock === 'boolean' ? product.inStock : true;

  let html = shellHtml;
  html = replaceOrFail(html, /<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`, 'title');
  html = setMetaName(html, 'description', description);
  html = replaceOrFail(
    html,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    'canonical link'
  );
  html = setMetaProperty(html, 'og:type', 'product');
  html = setMetaProperty(html, 'og:title', title);
  html = setMetaProperty(html, 'og:description', description);
  html = setMetaProperty(html, 'og:image', image);
  html = setMetaProperty(html, 'og:url', url);
  html = setMetaName(html, 'twitter:title', title);
  html = setMetaName(html, 'twitter:description', description);
  html = setMetaName(html, 'twitter:image', image);

  // data-page-schema lets the website's own code take this tag over instead of adding a second one.
  const schemaTag = `<script type="application/ld+json" data-page-schema="true">${safeJson(
    productSchema(product, siteUrl)
  )}</script>`;
  html = replaceOrFail(html, /<\/head>/, `    ${schemaTag}\n  </head>`, '</head>');

  const facts = [
    price > 0 ? `Price: ${formatUsd(price)}` : null,
    inStock ? 'In stock' : 'Out of stock',
    product.condition === 'used' ? 'Second-hand' : 'New',
    product.brand ? `Brand: ${product.brand}` : null,
    product.category ? `Category: ${product.category}` : null
  ].filter(Boolean);

  const specs = Array.isArray(product.specs)
    ? product.specs
        .filter((spec) => spec && spec.label && spec.value)
        .slice(0, 12)
        .map((spec) => `<li>${escapeHtml(spec.label)}: ${escapeHtml(spec.value)}</li>`)
        .join('')
    : '';

  const noscript = `<noscript>
      <div class="container py-12">
        <div class="panel space-y-4 p-8">
          <h1 class="text-2xl font-semibold text-ink">${escapeHtml(product.name)}</h1>
          <p class="text-sm text-muted">${facts.map(escapeHtml).join(' &middot; ')}</p>
          ${product.description ? `<p class="text-sm text-muted">${escapeHtml(product.description)}</p>` : ''}
          ${specs ? `<ul class="text-sm text-muted">${specs}</ul>` : ''}
          <p class="text-sm text-muted">Sold by ${STORE_NAME}, Hadadi Street, Batroun, Lebanon. Pay cash or with Whish, pick up in store or get it delivered.</p>
          <nav class="flex flex-wrap gap-4 text-sm font-semibold text-accent">
            <a href="/products">Browse products</a>
            <a href="/contact">Contact &amp; directions</a>
          </nav>
        </div>
      </div>
    </noscript>`;
  html = replaceOrFail(html, /<noscript>[\s\S]*?<\/noscript>/, noscript, 'noscript block');

  return html;
}
