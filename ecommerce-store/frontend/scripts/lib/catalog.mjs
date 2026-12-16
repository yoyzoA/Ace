// Fetches every product the public store API shows (hidden products are never returned).
// Shared by generate-sitemap.mjs and generate-product-pages.mjs.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const SITE_URL = (process.env.VITE_SITE_URL || 'https://acecomputerslb.com').replace(/\/$/, '');
export const API_BASE_URL = (process.env.VITE_API_BASE_URL || 'https://d3gq8urup3ba6k.cloudfront.net').replace(/\/$/, '');

// Product ids become folder names under dist/products/, so only accept real MongoDB ids.
export const isProductId = (id) => /^[a-f0-9]{24}$/i.test(String(id || ''));

// The deploy builds the website while the store API is being redeployed, so the API can
// briefly answer 502/503/504. Both build scripts share one copy of the catalog (kept in
// node_modules/.cache for a few minutes), and on a deploy build a failed fetch is tried
// again for about two minutes before giving up. Local builds don't wait.
const CACHE_FILE =
  process.env.ACE_CATALOG_CACHE || path.resolve('node_modules', '.cache', 'ace-catalog.json');
const CACHE_MAX_AGE_MS = 15 * 60 * 1000;
const RETRY_DELAYS_MS = process.env.VITE_API_BASE_URL ? [5000, 15000, 30000, 60000] : [];

let cached = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readCache() {
  try {
    const info = await stat(CACHE_FILE);
    if (Date.now() - info.mtimeMs > CACHE_MAX_AGE_MS) return null;
    const saved = JSON.parse(await readFile(CACHE_FILE, 'utf8'));
    return saved.apiBaseUrl === API_BASE_URL && Array.isArray(saved.products) ? saved.products : null;
  } catch {
    return null;
  }
}

async function writeCache(products) {
  try {
    await mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify({ apiBaseUrl: API_BASE_URL, products }));
  } catch {
    // only a speed-up; the next script fetches again
  }
}

async function fetchOnce() {
  const res = await fetch(`${API_BASE_URL}/api/products`, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) {
    const error = new Error(`Products API responded with ${res.status}`);
    error.retry = res.status >= 500;
    throw error;
  }
  const payload = await res.json();
  return (payload.data || [])
    .map((product) => ({ ...product, id: String(product.id || product._id || '') }))
    .filter((product) => isProductId(product.id));
}

export async function fetchCatalog({ retryDelaysMs = RETRY_DELAYS_MS } = {}) {
  if (cached) return cached;
  cached = await readCache();
  if (cached) return cached;

  for (let attempt = 0; ; attempt += 1) {
    try {
      cached = await fetchOnce();
      await writeCache(cached);
      return cached;
    } catch (error) {
      // a 4xx won't fix itself; a 5xx, timeout or dropped connection might
      const canRetry = error?.retry !== false && attempt < retryDelaysMs.length;
      if (!canRetry) throw error;
      console.warn(`[catalog] ${error?.message || error}; trying again in ${retryDelaysMs[attempt] / 1000}s.`);
      await sleep(retryDelaysMs[attempt]);
    }
  }
}
