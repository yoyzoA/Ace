import axios from 'axios';

const normalizeBaseUrl = (value) => String(value || '').replace(/\/+$/, '');
const DEFAULT_BASE_URL = 'http://localhost:4000';

export const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_ADMIN_API_BASE_URL || DEFAULT_BASE_URL);

// Sample-data mode for previews and screenshots: no server, no real data.
export const MOCK_MODE = import.meta.env.VITE_ADMIN_MOCK === 'true';

const TOKEN_STORAGE_KEY = 'ace_admin_token';

const storage = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  },
  set: (value) => {
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, value);
    } catch {
      /* ignore */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
};

export const getToken = () => (MOCK_MODE ? 'mock' : storage.get());
export const setToken = storage.set;
export const clearToken = storage.clear;

// Called when the server says the session expired, so the app can show the login screen.
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (handler) => {
  onUnauthorized = handler;
};

const client = axios.create({ baseURL: API_BASE_URL, timeout: 20000 });

client.interceptors.request.use(async (config) => {
  await waitForServer();
  const token = storage.get();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.code === 'ERR_NETWORK') serverReady = false; // check again on the next request
    if (error.response?.status === 401) {
      clearToken();
      onUnauthorized();
    }
    return Promise.reject(error);
  }
);

/*
  The desktop app starts the admin server itself, and it needs a few seconds (longer on a slow
  connection) to reach the database. Wait for it instead of failing straight away, and if it
  couldn't start, show the reason the app found.
*/
const shell = typeof window !== 'undefined' ? window.adminShell : undefined;
let serverReady = false;

export class ServerProblem extends Error {
  constructor(message, detail) {
    super(message);
    this.serverProblem = true;
    this.detail = detail;
  }
}

export const waitForServer = async (maxSeconds = 90) => {
  if (MOCK_MODE || serverReady || !shell?.backendStatus) return;
  const until = Date.now() + maxSeconds * 1000;
  while (Date.now() < until) {
    const status = await shell.backendStatus();
    if (status.state === 'ready') {
      serverReady = true;
      return;
    }
    if (status.state === 'failed') throw new ServerProblem(status.message, status.detail);
    if (status.state === 'stopped') await shell.restartBackend();
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new ServerProblem("The admin server is taking too long to connect to the database. Check that you're online, then try again.");
};

export const restartServer = async () => {
  serverReady = false;
  if (shell?.restartBackend) await shell.restartBackend();
};

export const openServerLog = () => shell?.openServerLog?.();

let mock = null;
const useMock = async () => {
  if (!mock) mock = await import('./mockApi');
  return mock;
};

export const getErrorMessage = (error) => {
  if (error?.serverProblem) return error.message;
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ERR_NETWORK') return "Can't reach the admin server. Check that it's running and you're online.";
  return error?.message || 'Something went wrong.';
};

export const login = async (email, password) => {
  if (MOCK_MODE) return { token: 'mock' };
  await waitForServer();
  const response = await axios.post(`${API_BASE_URL}/admin/auth/login`, { email, password });
  setToken(response.data.token);
  return response.data;
};

const listFrom = (data, key) => {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data[key])) return data[key];
  if (data && Array.isArray(data.items)) return data.items;
  return [];
};

const cleanSpecs = (specs) =>
  Array.isArray(specs)
    ? specs
        .map((spec) => ({
          label: String(spec?.label || '').trim(),
          value: String(spec?.value || '').trim()
        }))
        .filter((spec) => spec.label || spec.value)
    : [];

const cleanImages = (images) =>
  Array.isArray(images) ? images.map((image) => String(image).trim()).filter(Boolean) : [];

/*
  Builds the request body from only the fields that were given, so a quick
  change (like the Shown/Hidden switch) never blanks out the rest of the product.
*/
const productPayload = (input) => {
  const out = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  ['name', 'category', 'subcategory', 'brand', 'description'].forEach((key) => {
    if (has(key)) out[key] = String(input[key] ?? '').trim();
  });
  if (has('price')) out.price = Number(input.price);
  if (has('salePrice')) {
    const sale = Number(input.salePrice);
    out.salePrice = input.salePrice === null || input.salePrice === '' || !(sale > 0) ? null : sale;
  }
  if (has('stock')) out.stock = Math.max(0, Math.floor(Number(input.stock) || 0));
  if (has('featured')) out.featured = Boolean(input.featured);
  if (has('published')) out.published = Boolean(input.published);
  if (has('condition')) out.condition = input.condition === 'used' ? 'used' : 'new';
  if (has('images')) out.images = cleanImages(input.images);
  if (has('specs')) out.specs = cleanSpecs(input.specs);
  return out;
};

export const productId = (product) => product?._id || product?.id;

export const getProducts = async () => {
  if (MOCK_MODE) return (await useMock()).getProducts();
  const response = await client.get('/admin/products');
  return listFrom(response.data, 'products');
};

export const createProduct = async (input) => {
  if (MOCK_MODE) return (await useMock()).createProduct(productPayload(input));
  const response = await client.post('/admin/products', productPayload(input));
  return response.data;
};

export const updateProduct = async (id, changes) => {
  if (MOCK_MODE) return (await useMock()).updateProduct(id, productPayload(changes));
  const response = await client.put(`/admin/products/${id}`, productPayload(changes));
  return response.data;
};

export const deleteProduct = async (id) => {
  if (MOCK_MODE) return (await useMock()).deleteProduct(id);
  const response = await client.delete(`/admin/products/${id}`);
  return response.data;
};

// set: { published?, featured?, category?, subcategory?, brand? }
export const bulkUpdateProducts = async (ids, set) => {
  if (MOCK_MODE) return (await useMock()).bulk(ids, 'update', set);
  const response = await client.post('/admin/products/bulk', { ids, action: 'update', set });
  return response.data;
};

export const bulkDeleteProducts = async (ids) => {
  if (MOCK_MODE) return (await useMock()).bulk(ids, 'delete');
  const response = await client.post('/admin/products/bulk', { ids, action: 'delete' });
  return response.data;
};

export const getCategories = async () => {
  if (MOCK_MODE) return [];
  const response = await client.get('/admin/categories');
  return listFrom(response.data, 'categories');
};

export const createCategory = async (name) => {
  if (MOCK_MODE) return { name };
  const response = await client.post('/admin/categories', { name });
  return response.data;
};

export const getCategoryUsage = async () => {
  if (MOCK_MODE) return (await useMock()).categoryUsage();
  const response = await client.get('/admin/categories/usage');
  return response.data;
};

export const mergeCategory = async (from, to) => {
  if (MOCK_MODE) return (await useMock()).mergeCategory(from, to);
  const response = await client.post('/admin/categories/merge', { from, to });
  return response.data;
};

export const removeCategory = async (name) => {
  if (MOCK_MODE) return { removed: name };
  const response = await client.delete(`/admin/categories/${encodeURIComponent(name)}`);
  return response.data;
};

export const getBrands = async () => {
  if (MOCK_MODE) return [];
  const response = await client.get('/admin/brands');
  return listFrom(response.data, 'brands');
};

export const createBrand = async (name) => {
  if (MOCK_MODE) return { name };
  const response = await client.post('/admin/brands', { name });
  return response.data;
};

export const getOrders = async () => {
  if (MOCK_MODE) return (await useMock()).getOrders();
  const response = await client.get('/admin/orders');
  return listFrom(response.data, 'orders');
};

export const getOrderById = async (id) => {
  if (MOCK_MODE) return (await useMock()).getOrders().find((order) => order._id === id);
  const response = await client.get(`/admin/orders/${id}`);
  return response.data;
};

export const updateOrderStatus = async (id, status) => {
  if (MOCK_MODE) return (await useMock()).updateOrderStatus(id, status);
  const response = await client.patch(`/admin/orders/${id}/status`, { status });
  return response.data;
};

// Pickup orders: mark as packed and waiting at the store (ready = true), or take that back.
export const setOrderReady = async (id, ready) => {
  if (MOCK_MODE) return (await useMock()).setOrderReady(id, ready);
  const response = await client.patch(`/admin/orders/${id}/ready`, { ready });
  return response.data;
};

/* ---------- ACE points ---------- */

// The customer's points for one order: what they have and what using them would take off.
export const getOrderPoints = async (id) => {
  if (MOCK_MODE) return (await useMock()).getOrderPoints(id);
  const response = await client.get(`/admin/orders/${id}/points`);
  return response.data;
};

// Use the customer's points on a pending order (use = true), or take them off again.
export const setOrderPoints = async (id, use) => {
  if (MOCK_MODE) return (await useMock()).setOrderPoints(id, use);
  const response = await client.patch(`/admin/orders/${id}/points`, { use });
  return response.data;
};

// Customers & points page: balances (search by phone or name), totals, past orders to count.
export const getPointsAccounts = async (search = '') => {
  if (MOCK_MODE) return (await useMock()).getPointsAccounts(search);
  const response = await client.get('/admin/points', { params: search ? { search } : {} });
  return response.data;
};

export const getPointsAccount = async (phone) => {
  if (MOCK_MODE) return (await useMock()).getPointsAccount(phone);
  const response = await client.get(`/admin/points/${encodeURIComponent(phone)}`);
  return response.data;
};

// Add (positive) or remove (negative) points by hand, with a reason.
export const adjustPoints = async (phone, points, note) => {
  if (MOCK_MODE) return (await useMock()).adjustPoints(phone, points, note);
  const response = await client.post(`/admin/points/${encodeURIComponent(phone)}/adjust`, { points, note });
  return response.data;
};

// Free points held with no pending order using them.
export const freeStuckPoints = async (phone) => {
  if (MOCK_MODE) return (await useMock()).freeStuckPoints(phone);
  const response = await client.post(`/admin/points/${encodeURIComponent(phone)}/free-held`, {});
  return response.data;
};

// Give points for orders completed before the points program. Safe to run again.
export const countPastOrders = async () => {
  if (MOCK_MODE) return (await useMock()).countPastOrders();
  const response = await client.post('/admin/points/count-past-orders', {}, { timeout: 120000 });
  return response.data;
};

export const getAnalyticsSummary = async () => {
  if (MOCK_MODE) return (await useMock()).getSummary();
  const response = await client.get('/admin/analytics/summary');
  return response.data;
};

// Website visits next to orders and sales. range: 'today', '7d', '30d' or '90d'.
export const getTraffic = async (range = '30d') => {
  if (MOCK_MODE) return (await useMock()).getTraffic(range);
  const response = await client.get('/admin/analytics/traffic', { params: { range } });
  return response.data;
};

/* ---------- Photo uploads ---------- */

export const getUploadStatus = async () => {
  if (MOCK_MODE) return { configured: true };
  const response = await client.get('/admin/uploads/status');
  return response.data;
};

// Uploads photos; the server cleans them up and stores them on the website.
// Returns [{ url, name }]. onProgress gets a number from 0 to 1.
export const uploadImages = async (files, onProgress = () => {}) => {
  if (MOCK_MODE) {
    for (let p = 0.2; p <= 1; p += 0.2) {
      onProgress(p);
      await new Promise((r) => setTimeout(r, 120));
    }
    return [...files].map((file) => ({ url: URL.createObjectURL(file), name: file.name }));
  }
  const form = new FormData();
  [...files].forEach((file) => form.append('photos', file, file.name));
  const response = await client.post('/admin/uploads/images', form, {
    timeout: 120000,
    onUploadProgress: (event) => {
      if (event.total) onProgress(event.loaded / event.total);
    }
  });
  return response.data?.uploaded || [];
};
