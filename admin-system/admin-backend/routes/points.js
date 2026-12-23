const express = require('express');
const { listAccounts, accountDetail, adjustPoints, countPastOrders, freeStuckPoints } = require('../services/points');

// ACE points for the Customers & points page. Admin only (mounted behind requireAuth).
const router = express.Router();

const send = (res, error, fallback) =>
  res.status(error.status || 500).json({ message: error.status ? error.message : fallback });

router.get('/', async (req, res) => {
  try {
    return res.json(await listAccounts(req.query?.search));
  } catch (error) {
    return send(res, error, 'Failed to load points.');
  }
});

// Give points for orders completed before the points program started. Safe to run again:
// an order is only ever counted once.
router.post('/count-past-orders', async (req, res) => {
  try {
    return res.json(await countPastOrders());
  } catch (error) {
    return send(res, error, 'Failed to count past orders.');
  }
});

router.get('/:phone', async (req, res) => {
  try {
    return res.json(await accountDetail(req.params.phone));
  } catch (error) {
    return send(res, error, 'Failed to load this customer.');
  }
});

router.post('/:phone/adjust', async (req, res) => {
  try {
    return res.json(await adjustPoints(req.params.phone, req.body?.points, req.body?.note));
  } catch (error) {
    return send(res, error, 'Failed to change points.');
  }
});

// Free points held with no pending order using them.
router.post('/:phone/free-held', async (req, res) => {
  try {
    return res.json(await freeStuckPoints(req.params.phone));
  } catch (error) {
    return send(res, error, 'Failed to free the held points.');
  }
});

module.exports = router;
