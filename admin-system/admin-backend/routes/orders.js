const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { sendOrderEmail } = require('../services/orderEmails');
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
const withEmailStatus = (order, emailStatus) => ({
  ...(typeof order.toJSON === 'function' ? order.toJSON() : order),
  emailStatus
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

    const emailStatus = await sendOrderEmail(order, nextStatus);
    return res.json(withEmailStatus(order, emailStatus));
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to update order.' });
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
