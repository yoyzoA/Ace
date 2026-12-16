// Fetches every product the public store API shows (hidden products are never returned).
// Shared by generate-sitemap.mjs and generate-product-pages.mjs.

export const SITE_URL = (process.env.VITE_SITE_URL || 'https://acecomputerslb.com').replace(/\/$/, '');
export const API_BASE_URL = (process.env.VITE_API_BASE_URL || 'https://d3gq8urup3ba6k.cloudfront.net').replace(/\/$/, '');

// Product ids become folder names under dist/products/, so only accept real MongoDB ids.
export const isProductId = (id) => /^[a-f0-9]{24}$/i.test(String(id || ''));

let cached = null;

export async function fetchCatalog() {
  if (cached) return cached;
  const res = await fetch(`${API_BASE_URL}/api/products`);
  if (!res.ok) {
    throw new Error(`Products API responded with ${res.status}`);
  }
  const payload = await res.json();
  cached = (payload.data || [])
    .map((product) => ({ ...product, id: String(product.id || product._id || '') }))
    .filter((product) => isProductId(product.id));
  return cached;
}
