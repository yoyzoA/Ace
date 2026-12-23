const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { sendOrderEmail } = require('../services/orderEmails');
const { pointsOptionForOrder, usePointsOnOrder, removePointsFromOrder, settleOrderPoints } = require('../services/points');
const router = express.Router();

const createHttpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const normalizeStatus = (value) => {
  if (!value) {
    return null;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'completed') {
    return 'Completed';
  }
  if (normalized === 'cancelled' || normalized === 'canceled') {
    return 'Cancelled';
  }
  if (normalized === 'pending') {
    return 'Pending';
  }
  return null;
};

// The order as the admin app expects it, plus what happened with the customer email.
const withEmailStatus = (order, emailStatus, extra = {}) => ({
  ...(typeof order.toJSON === 'function' ? order.toJSON() : order),
  emailStatus,
  ...extra
});

const isTransactionError = (error) => {
  const message = error?.message || '';
  return (
    message.includes('Transaction numbers are only allowed') ||
    message.includes('replica set') ||
    message.includes('mongos')
  );
};

const applyProductAdjustments = async (order, nextStatus, session, log) => {
  for (const item of order.items) {
    const query = { _id: item.productId };
    let update = null;

    if (nextStatus === 'Completed') {
      query.reserved = { $gte: item.quantity };
      query.stock = { $gte: item.quantity };
      update = { $inc: { reserved: -item.quantity, stock: -item.quantity } };
    } else if (nextStatus === 'Cancelled') {
      query.reserved = { $gte: item.quantity };
      update = { $inc: { reserved: -item.quantity } };
    }

    const options = session ? { session } : undefined;
    const result = await Product.updateOne(query, update, options);

    if (!result || result.matchedCount === 0) {
      throw createHttpError(409, 'Unable to update stock for this order.');
    }

    if (log) {
      log.push(item);
    }
  }
};

const rollbackAdjustments = async (items, nextStatus) => {
  await Promise.all(
    items.map((item) => {
      if (nextStatus === 'Completed') {
        return Product.updateOne(
          { _id: item.productId },
          { $inc: { reserved: item.quantity, stock: item.quantity } }
        );
      }
      return Product.updateOne(
        { _id: item.productId },
        { $inc: { reserved: item.quantity } }
      );
    })
  );
};

const updateOrderWithTransaction = async (orderId, nextStatus) => {
  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);
      if (!order) {
        throw createHttpError(404, 'Order not found.');
      }

      if (order.status !== 'Pending') {
        throw createHttpError(400, 'Only pending orders can be updated.');
      }

      await applyProductAdjustments(order, nextStatus, session);

      order.status = nextStatus;
      order.completedAt = nextStatus === 'Completed' ? new Date() : null;
      await order.save({ session });
      updatedOrder = order;
    });
  } finally {
    session.endSession();
  }

  return updatedOrder;
};

const updateOrderWithoutTransaction = async (orderId, nextStatus) => {
  const order = await Order.findById(orderId);
  if (!order) {
    throw createHttpError(404, 'Order not found.');
  }

  if (order.status !== 'Pending') {
    throw createHttpError(400, 'Only pending orders can be updated.');
  }

  const adjustmentLog = [];

  try {
    await applyProductAdjustments(order, nextStatus, null, adjustmentLog);

    const updateResult = await Order.updateOne(
      { _id: orderId, status: 'Pending' },
      {
        $set: {
          status: nextStatus,
          completedAt: nextStatus === 'Completed' ? new Date() : null
        }
      }
    );

    if (!updateResult || updateResult.matchedCount === 0) {
      throw createHttpError(409, 'Order status changed while processing.');
    }
  } catch (error) {
    if (adjustmentLog.length) {
      await rollbackAdjustments(adjustmentLog, nextStatus);
    }
    throw error;
  }

  return await Order.findById(orderId);
};

router.get('/', async (req, res) => {
  try {
    const orders = await Order.find().sort({ createdAt: -1 });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ message: 'Failed to load orders.' });
  }
});

router.get('/:id', async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Invalid order id.' });
  }

  try {
    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    return res.json(order);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load order.' });
  }
});

router.patch('/:id/status', async (req, res) => {
  const { id } = req.params;
  const nextStatus = normalizeStatus(req.body?.status);

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Invalid order id.' });
  }

  if (!nextStatus || nextStatus === 'Pending') {
    return res.status(400).json({ message: 'Status must be Completed or Cancelled.' });
  }

  try {
    let order;

    try {
      order = await updateOrderWithTransaction(id, nextStatus);
    } catch (error) {
      if (!isTransactionError(error)) {
        throw error;
      }
      order = await updateOrderWithoutTransaction(id, nextStatus);
    }

    // Points: earned and spent on Completed, given back on Cancelled. A failure here never
    // undoes the order change; the Customers & points page counts any order left over.
    let pointsStatus;
    try {
      pointsStatus = { ok: true, ...(await settleOrderPoints(order)) };
      if (pointsStatus.counted) order = (await Order.findById(order._id)) || order;
    } catch (error) {
      console.error('Points not counted for order', String(order._id), error?.message);
      pointsStatus = { ok: false, message: "The order was updated, but its points weren't counted yet. Use Count past orders on the Customers & points page." };
    }

    const emailStatus = await sendOrderEmail(order, nextStatus);
    return res.json(withEmailStatus(order, emailStatus, { pointsStatus }));
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to update order.' });
  }
});

// The customer's points for this order: what they have, and what using them would take off.
router.get('/:id/points', async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Invalid order id.' });
  }
  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    return res.json(await pointsOptionForOrder(order));
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load points.' });
  }
});

// Use the customer's points on a pending order (after confirming it's really them), or take
// them off again. The points stay held until the order is completed or cancelled.
router.patch('/:id/points', async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Invalid order id.' });
  }
  if (typeof req.body?.use !== 'boolean') {
    return res.status(400).json({ message: 'Say whether to use points (true or false).' });
  }
  try {
    const order = req.body.use ? await usePointsOnOrder(id) : await removePointsFromOrder(id);
    return res.json(order);
  } catch (error) {
    return res.status(error.status || 500).json({ message: error.status ? error.message : 'Failed to update points.' });
  }
});

// Mark a pending pickup order as ready (packed and waiting at the store), or take that back.
// This doesn't change the order's status or stock: it stays Pending until it is picked up.
router.patch('/:id/ready', async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Invalid order id.' });
  }

  if (typeof req.body?.ready !== 'boolean') {
    return res.status(400).json({ message: 'Say whether the order is ready (true or false).' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }
    if (order.deliveryMethod !== 'pickup') {
      return res.status(400).json({ message: 'Only pickup orders can be marked ready for pickup.' });
    }
    if (order.status !== 'Pending') {
      return res.status(400).json({ message: 'Only pending orders can be marked ready for pickup.' });
    }

    const updated = await Order.findOneAndUpdate(
      { _id: id, status: 'Pending', deliveryMethod: 'pickup' },
      { $set: { readyAt: req.body.ready ? new Date() : null } },
      { new: true }
    );
    if (!updated) {
      return res.status(409).json({ message: 'Order status changed while processing.' });
    }

    // Email the customer only when it becomes ready, not when that is taken back.
    const emailStatus = req.body.ready ? await sendOrderEmail(updated, 'ready') : { sent: false, reason: 'none' };
    return res.json(withEmailStatus(updated, emailStatus));
  } catch (error) {
    return res.status(500).json({ message: 'Failed to update order.' });
  }
});

module.exports = router;
