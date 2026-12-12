// Talks to the store server's phone routes (/api/mobile/...). With VITE_MOBILE_MOCK=true
// it uses sample data instead, so the screens can be tried on a computer.
import { Preferences } from '@capacitor/preferences';
import { mockApi } from './mockApi';

export const API_BASE_URL = (import.meta.env.VITE_MOBILE_API_BASE_URL || '').replace(/\/+$/, '');
export const USE_MOCK = import.meta.env.VITE_MOBILE_MOCK === 'true';

const SESSION_KEY = 'ace-admin-session';
let session = null;
let signedOutHandler = () => {};

export const onSignedOut = (handler) => {
  signedOutHandler = handler;
};

export const loadSession = async () => {
  const { value } = await Preferences.get({ key: SESSION_KEY });
  if (!value) return null;
  try {
    const saved = JSON.parse(value);
    if (!saved.token || new Date(saved.expiresAt).getTime() < Date.now() + 60_000) {
      await Preferences.remove({ key: SESSION_KEY });
      return null;
    }
    session = saved;
    return session;
  } catch {
    return null;
  }
};

const saveSession = async (value) => {
  session = value;
  if (value) await Preferences.set({ key: SESSION_KEY, value: JSON.stringify(value) });
  else await Preferences.remove({ key: SESSION_KEY });
};

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const request = async (path, { method = 'GET', body, auth = true } = {}) => {
  if (!API_BASE_URL) throw new ApiError('The app was built without the store server address.', 0);

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && session?.token) headers.Authorization = `Bearer ${session.token}`;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/mobile${path}`, {
      method,
      headers,
      cache: 'no-store',
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError("Can't reach the store server. Check the phone's internet connection.", 0);
  }

  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = {};
  }

  if (response.status === 401 && auth) {
    await saveSession(null);
    signedOutHandler(payload.message || 'Please sign in again.');
  }
  if (!response.ok) {
    throw new ApiError(payload.message || payload.error || `The server answered with an error (${response.status}).`, response.status);
  }
  return payload;
};

const realApi = {
  async signIn(password, deviceLabel) {
    const result = await request('/login', { method: 'POST', body: { password, deviceLabel }, auth: false });
    await saveSession({ token: result.token, expiresAt: result.expiresAt });
    return result;
  },
  async signOut(pushToken) {
    if (pushToken) {
      try {
        await request('/devices', { method: 'DELETE', body: { token: pushToken } });
      } catch {
        // Signing out still works offline; the server drops the phone later.
      }
    }
    await saveSession(null);
  },
  me: () => request('/me'),
  listOrders: (status = 'Pending', before) =>
    request(`/orders?status=${encodeURIComponent(status)}${before ? `&before=${encodeURIComponent(before)}` : ''}`),
  getOrder: (id) => request(`/orders/${encodeURIComponent(id)}`),
  setOrderStatus: (id, status) => request(`/orders/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status } }),
  stats: (range = '7d') => request(`/stats?range=${encodeURIComponent(range)}`),
  registerDevice: (token, label) => request('/devices', { method: 'POST', body: { token, platform: 'android', label } })
};

export const api = USE_MOCK ? mockApi : realApi;
