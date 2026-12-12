// Sign-in for the ACE Admin phone app. One shared password, set on the server in the
// Elastic Beanstalk environment property MOBILE_ADMIN_PASSWORD (at least 12 characters).
// Sessions are signed with MOBILE_SESSION_SECRET (at least 32 random characters).
// Changing the password signs every phone out.
const crypto = require('crypto');

const MIN_PASSWORD = 12;
const MIN_SECRET = 32;
const MAX_FAILURES_PER_ADDRESS = 5;
const ADDRESS_LOCK_MS = 15 * 60 * 1000;
// Wrong passwords from all addresses together; stops slow guessing spread over many addresses.
const MAX_FAILURES_TOTAL = 30;
const TOTAL_WINDOW_MS = 60 * 60 * 1000;

const sessionDays = () => Math.min(Math.max(Number(process.env.MOBILE_SESSION_DAYS) || 30, 1), 90);

// Why the phone sign-in is off, or null when it's set up.
const setupProblem = () => {
  if ((process.env.MOBILE_ADMIN_PASSWORD || '').length < MIN_PASSWORD) {
    return `Phone sign-in isn't set up on the server yet (MOBILE_ADMIN_PASSWORD, ${MIN_PASSWORD}+ characters).`;
  }
  if ((process.env.MOBILE_SESSION_SECRET || '').length < MIN_SECRET) {
    return `Phone sign-in isn't set up on the server yet (MOBILE_SESSION_SECRET, ${MIN_SECRET}+ characters).`;
  }
  return null;
};

const hmac = (text) => crypto.createHmac('sha256', process.env.MOBILE_SESSION_SECRET).update(text).digest('base64url');

// A short fingerprint of the current password, kept in each session so a new password ends old sessions.
const passwordVersion = () => hmac(`password:${process.env.MOBILE_ADMIN_PASSWORD}`).slice(0, 16);

const sameText = (a, b) => {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
};

const createSession = (now = Date.now()) => {
  const expiresAt = now + sessionDays() * 86400_000;
  const payload = Buffer.from(JSON.stringify({ sub: 'mobile-admin', pv: passwordVersion(), exp: expiresAt })).toString('base64url');
  return { token: `${payload}.${hmac(payload)}`, expiresAt: new Date(expiresAt).toISOString() };
};

const readSession = (token, now = Date.now()) => {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature || !sameText(signature, hmac(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.sub !== 'mobile-admin' || data.pv !== passwordVersion() || !(data.exp > now)) return null;
    return data;
  } catch {
    return null;
  }
};

// ---- wrong-password limits ----
const failures = new Map();
let totalFailures = [];

const lockedFor = (address, now = Date.now()) => {
  totalFailures = totalFailures.filter((t) => t > now - TOTAL_WINDOW_MS);
  if (totalFailures.length >= MAX_FAILURES_TOTAL) return totalFailures[0] + TOTAL_WINDOW_MS - now;
  const entry = failures.get(address);
  if (!entry) return 0;
  if (now - entry.first > ADDRESS_LOCK_MS) {
    failures.delete(address);
    return 0;
  }
  return entry.count >= MAX_FAILURES_PER_ADDRESS ? entry.first + ADDRESS_LOCK_MS - now : 0;
};

const MAX_TRACKED_ADDRESSES = 5000;

const recordFailure = (address, now = Date.now()) => {
  totalFailures.push(now);
  // Forget old entries so guesses from very many addresses can't fill the server's memory.
  if (failures.size >= MAX_TRACKED_ADDRESSES) {
    for (const [key, entry] of failures) if (now - entry.first > ADDRESS_LOCK_MS) failures.delete(key);
    if (failures.size >= MAX_TRACKED_ADDRESSES) failures.delete(failures.keys().next().value);
  }
  const entry = failures.get(address);
  if (!entry || now - entry.first > ADDRESS_LOCK_MS) failures.set(address, { count: 1, first: now });
  else entry.count += 1;
};

const login = (req, res) => {
  const problem = setupProblem();
  if (problem) return res.status(503).json({ message: problem });

  const address = req.ip || 'unknown';
  const wait = lockedFor(address);
  if (wait > 0) {
    return res
      .status(429)
      .json({ message: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60000)} minutes.` });
  }

  const password = req.body?.password;
  if (!password || typeof password !== 'string' || !sameText(password, process.env.MOBILE_ADMIN_PASSWORD)) {
    recordFailure(address);
    return res.status(401).json({ message: 'That password is not right.' });
  }

  failures.delete(address);
  return res.json(createSession());
};

const requireMobileAuth = (req, res, next) => {
  const problem = setupProblem();
  if (problem) return res.status(503).json({ message: problem });
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    // If the app sent a sign-in but none arrived, something in between (CloudFront) dropped it.
    return res.status(401).json({ message: 'Please sign in again.' });
  }
  const session = readSession(token);
  if (!session) return res.status(401).json({ message: 'Your sign-in has ended. Please sign in again.' });
  req.mobileSession = session;
  return next();
};

module.exports = {
  login,
  requireMobileAuth,
  createSession,
  readSession,
  setupProblem,
  passwordVersion,
  _resetLimits: () => {
    failures.clear();
    totalFailures = [];
  }
};
