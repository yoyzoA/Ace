// Routes for the ACE Admin phone app, under /api/mobile. Everything except sign-in needs the
// phone app's session. Product editing stays in the desktop app on the shop computer.
const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Device = require('../models/Device');
const push = require('../services/push');
const { login, requireMobileAuth } = require('./auth');
const { setOrderStatus } = require('./orderStatus');
const { buildStats } = require('./stats');

const router = express.Router();
const PAGE_SIZE = 30;
const STATUSES = ['Pending', 'Completed', 'Cancelled'];

// Order details must never be kept by CloudFront or anything else in between.
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, private');
  next();
});

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('Phone app request failed', error);
    res.status(status).json({ message: status >= 500 ? 'Something went wrong on the server.' : error.message });
  }
};

router.post('/login', login);
router.use(requireMobileAuth);

router.get(
  '/me',
  handle(async (req, res) => {
    res.json({ alerts: push.isConfigured(), devices: await Device.countDocuments({}) });
  })
);

router.get(
  '/orders',
  handle(async (req, res) => {
    const filter = {};
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status;
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    if (before && !Number.isNaN(before.getTime())) filter.createdAt = { $lt: before };
    const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(PAGE_SIZE + 1).lean();
    res.json({ orders: orders.slice(0, PAGE_SIZE), hasMore: orders.length > PAGE_SIZE });
  })
);

router.get(
  '/orders/:id',
  handle(async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: 'Invalid order id.' });
    const order = await Order.findById(req.params.id).lean();
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    return res.json(order);
  })
);

router.patch(
  '/orders/:id/status',
  handle(async (req, res) => {
    res.json(await setOrderStatus(req.params.id, req.body?.status));
  })
);

router.get(
  '/stats',
  handle(async (req, res) => {
    res.json(await buildStats(String(req.query.range || '7d')));
  })
);

const validToken = (token) => typeof token === 'string' && token.length >= 20 && token.length <= 4096;

router.post(
  '/devices',
  handle(async (req, res) => {
    const { token, label } = req.body || {};
    if (!validToken(token)) return res.status(400).json({ message: 'Invalid alert address.' });
    await Device.updateOne(
      { token },
      {
        $set: {
          platform: 'android',
          label: String(label || '').slice(0, 60),
          lastSeenAt: new Date(),
          sessionVersion: req.mobileSession.pv,
          sessionExpiresAt: new Date(req.mobileSession.exp)
        }
      },
      { upsert: true }
    );
    return res.json({ ok: true, alerts: push.isConfigured() });
  })
);

router.delete(
  '/devices',
  handle(async (req, res) => {
    const { token } = req.body || {};
    if (validToken(token)) await Device.deleteOne({ token });
    res.json({ ok: true });
  })
);

module.exports = router;
