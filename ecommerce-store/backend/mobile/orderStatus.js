// Marking an order delivered or cancelled, with the same stock rules as the ACE Admin desktop app
// (admin-system/admin-backend/routes/orders.js). Keep the two in step.
// Delivered: the items leave stock and their reservation. Cancelled: the reservation is released.
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');

const httpError = (status, message) => Object.assign(new Error(message), { status });

const normalizeStatus = (value) => {
  const text = String(value || '').trim().toLowerCase();
  if (text === 'completed' || text === 'delivered') return 'Completed';
  if (text === 'cancelled' || text === 'canceled') return 'Cancelled';
  return null;
};

const isTransactionError = (error) => {
  const message = error?.message || '';
  return message.includes('Transaction numbers are only allowed') || message.includes('replica set') || message.includes('mongos');
};

const applyProductAdjustments = async (order, nextStatus, session, log) => {
  for (const item of order.items) {
    const query = { _id: item.productId, reserved: { $gte: item.quantity } };
    let update;
    if (nextStatus === 'Completed') {
      query.stock = { $gte: item.quantity };
      update = { $inc: { reserved: -item.quantity, stock: -item.quantity } };
    } else {
      update = { $inc: { reserved: -item.quantity } };
    }
    const result = await Product.updateOne(query, update, session ? { session } : undefined);
    if (!result || result.matchedCount === 0) throw httpError(409, "The stock for this order couldn't be updated. Check it in ACE Admin on the shop computer.");
    if (log) log.push(item);
  }
};

const rollbackAdjustments = (items, nextStatus) =>
  Promise.all(
    items.map((item) =>
      Product.updateOne(
        { _id: item.productId },
        { $inc: nextStatus === 'Completed' ? { reserved: item.quantity, stock: item.quantity } : { reserved: item.quantity } }
      )
    )
  );

const withTransaction = async (orderId, nextStatus) => {
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);
      if (!order) throw httpError(404, 'Order not found.');
      if (order.status !== 'Pending') throw httpError(400, 'Only orders that are still waiting can be changed.');
      await applyProductAdjustments(order, nextStatus, session);
      order.status = nextStatus;
      order.completedAt = nextStatus === 'Completed' ? new Date() : null;
      await order.save({ session });
      updated = order;
    });
  } finally {
    session.endSession();
  }
  return updated;
};

const withoutTransaction = async (orderId, nextStatus) => {
  const order = await Order.findById(orderId);
  if (!order) throw httpError(404, 'Order not found.');
  if (order.status !== 'Pending') throw httpError(400, 'Only orders that are still waiting can be changed.');
  const log = [];
  try {
    await applyProductAdjustments(order, nextStatus, null, log);
    const result = await Order.updateOne(
      { _id: orderId, status: 'Pending' },
      { $set: { status: nextStatus, completedAt: nextStatus === 'Completed' ? new Date() : null } }
    );
    if (!result || result.matchedCount === 0) throw httpError(409, 'Someone else changed this order at the same time. Refresh and check it.');
  } catch (error) {
    if (log.length) await rollbackAdjustments(log, nextStatus);
    throw error;
  }
  return Order.findById(orderId);
};

const setOrderStatus = async (orderId, requested) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) throw httpError(400, 'Invalid order id.');
  const nextStatus = normalizeStatus(requested);
  if (!nextStatus) throw httpError(400, 'Status must be Completed or Cancelled.');
  try {
    return await withTransaction(orderId, nextStatus);
  } catch (error) {
    if (!isTransactionError(error)) throw error;
    return withoutTransaction(orderId, nextStatus);
  }
};

module.exports = { setOrderStatus, normalizeStatus };
