// ACE points in the database: balances, holds on pending orders, earning on completed orders,
// counting past orders, changes by hand and expiry. The rules themselves are in lib/points.js.
//
// Every step is guarded so that it can't count twice: an order's points are settled once
// (order.pointsCounted), and points are only held or taken back with a conditional update.
const Order = require('../models/Order');
const PointsAccount = require('../models/PointsAccount');
const PointsEntry = require('../models/PointsEntry');
const { RULES, phoneKey, pointsEarnedFor, pointsToUse, discountFor, expiresAt, isExpired } = require('../lib/points');

const createHttpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;

const free = (account) => Math.max((account?.balance || 0) - (account?.held || 0), 0);

// The account as ACE Admin shows it.
const describe = (account) => ({
  phone: account.phone,
  displayPhone: account.displayPhone || account.phone,
  name: account.name || '',
  balance: account.balance || 0,
  held: account.held || 0,
  free: free(account),
  worth: discountFor(free(account)),
  lastEarnedAt: account.lastEarnedAt || null,
  expiresAt: expiresAt(account.lastEarnedAt)
});

// Expire one account's points if their date has passed. Returns the account as it is now.
const expireIfDue = async (account, now = new Date()) => {
  if (!isExpired(account, now)) return account;
  const result = await PointsAccount.updateOne(
    { _id: account._id, balance: account.balance, held: 0 },
    { $set: { balance: 0 } }
  );
  if (result?.modifiedCount) {
    await PointsEntry.create({
      phone: account.phone,
      kind: 'expire',
      points: -account.balance,
      note: `No completed order for ${RULES.expiryMonths} months`
    });
    return { ...(account.toObject ? account.toObject() : account), balance: 0 };
  }
  return (await PointsAccount.findById(account._id).lean()) || account;
};

// Expire every account whose points are due (run before showing the list).
const expireDueAccounts = async (now = new Date()) => {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - RULES.expiryMonths);
  const due = await PointsAccount.find({ balance: { $gt: 0 }, held: 0, lastEarnedAt: { $lte: cutoff } }).lean();
  for (const account of due) {
    await expireIfDue(account, now);
  }
  return due.length;
};

const findAccount = async (phoneInput) => {
  const phone = phoneKey(phoneInput);
  if (!phone) return null;
  const account = await PointsAccount.findOne({ phone }).lean();
  return account ? expireIfDue(account) : null;
};

/* ---------- pending orders: use points, or take them off again ---------- */

// What a pending order could take off with the customer's points right now.
const pointsOptionForOrder = async (order) => {
  const account = await findAccount(order.customer?.phone);
  const available = free(account);
  const points = order.pointsUsed > 0 ? order.pointsUsed : pointsToUse(available, order.subtotal);
  return {
    phone: phoneKey(order.customer?.phone),
    account: account ? describe(account) : null,
    requested: Boolean(order.pointsRequested),
    used: order.pointsUsed || 0,
    discount: order.pointsDiscount || 0,
    canUse: order.status === 'Pending' && !(order.pointsUsed > 0) && points > 0,
    pointsToUse: points,
    discountToUse: discountFor(points),
    minToSpend: RULES.minToSpend
  };
};

const usePointsOnOrder = async (orderId) => {
  const order = await Order.findById(orderId);
  if (!order) throw createHttpError(404, 'Order not found.');
  if (order.status !== 'Pending') throw createHttpError(400, 'Points can only be used on a pending order.');
  if (order.pointsUsed > 0) throw createHttpError(400, 'This order already uses points.');

  const phone = phoneKey(order.customer?.phone);
  const account = await findAccount(phone);
  const available = free(account);
  const points = pointsToUse(available, order.subtotal);
  if (!points) {
    throw createHttpError(
      400,
      available < RULES.minToSpend
        ? `This customer has ${available} points free to use. They need ${RULES.minToSpend} to spend them.`
        : 'This order is too small to use points on.'
    );
  }

  const held = await PointsAccount.updateOne(
    { phone, $expr: { $gte: [{ $subtract: ['$balance', '$held'] }, points] } },
    { $inc: { held: points } }
  );
  if (!held?.modifiedCount) throw createHttpError(409, "The customer's points changed. Open the order again.");

  const discount = discountFor(points);
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: 'Pending', pointsUsed: { $in: [0, null] } },
    {
      $set: {
        pointsUsed: points,
        pointsDiscount: discount,
        total: roundMoney(order.subtotal - discount + (order.deliveryFee || 0))
      }
    },
    { new: true }
  );
  if (!updated) {
    await PointsAccount.updateOne({ phone, held: { $gte: points } }, { $inc: { held: -points } });
    throw createHttpError(409, 'The order changed while processing. Open it again.');
  }
  return updated;
};

const removePointsFromOrder = async (orderId) => {
  const order = await Order.findById(orderId);
  if (!order) throw createHttpError(404, 'Order not found.');
  if (order.status !== 'Pending') throw createHttpError(400, 'Points can only be changed on a pending order.');
  const points = order.pointsUsed || 0;
  if (!points) return order;

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: 'Pending', pointsUsed: points },
    { $set: { pointsUsed: 0, pointsDiscount: 0, total: roundMoney(order.subtotal + (order.deliveryFee || 0)) } },
    { new: true }
  );
  if (!updated) throw createHttpError(409, 'The order changed while processing. Open it again.');
  await PointsAccount.updateOne(
    { phone: phoneKey(order.customer?.phone), held: { $gte: points } },
    { $inc: { held: -points } }
  );
  return updated;
};

/* ---------- completed or cancelled orders ---------- */

// Settle an order's points once: on Completed, take the points it used and add the points it
// earned; on Cancelled, give back the points it held. pastOrder marks orders completed before
// the points program, counted from the Customers & points page.
const settleOrderPoints = async (order, { pastOrder = false } = {}) => {
  if (!order || !['Completed', 'Cancelled'].includes(order.status)) return { counted: false };

  const claim = await Order.updateOne(
    { _id: order._id, status: order.status, pointsCounted: { $ne: true } },
    { $set: { pointsCounted: true } }
  );
  if (!claim?.modifiedCount) return { counted: false };

  const phone = phoneKey(order.customer?.phone);
  const used = order.pointsUsed || 0;
  // Once the balance has changed, the order must stay counted, or a later count would add it twice.
  let balanceChanged = false;

  try {
    if (!phone) return { counted: true, earned: 0 };

    if (order.status === 'Cancelled') {
      if (used > 0) {
        await PointsAccount.updateOne({ phone, held: { $gte: used } }, { $inc: { held: -used } });
      }
      return { counted: true, earned: 0, returned: used };
    }

    const earned = pointsEarnedFor(order);
    if (!earned && !used) return { counted: true, earned: 0 };

    // Points from long ago expire first, so a new order doesn't bring them back.
    const existing = await PointsAccount.findOne({ phone }).lean();
    if (existing) await expireIfDue(existing);

    const completedAt = order.completedAt || new Date();
    const update = {
      $inc: { balance: earned - used, held: -used },
      $set: { name: order.customer?.name || '', displayPhone: order.customer?.phone || '' }
    };
    if (earned) update.$max = { lastEarnedAt: completedAt };
    await PointsAccount.updateOne({ phone }, update, { upsert: true });
    balanceChanged = true;

    // The balance is right from here on. If writing the history fails, say so but keep the count.
    try {
      const entries = [];
      if (used) entries.push({ phone, kind: 'spend', points: -used, orderId: order._id });
      if (earned) entries.push({ phone, kind: pastOrder ? 'past-order' : 'earn', points: earned, orderId: order._id });
      if (entries.length) await PointsEntry.insertMany(entries);
      await Order.updateOne({ _id: order._id }, { $set: { pointsEarned: earned } });
    } catch (error) {
      console.error('Points counted, but their history was not saved for order', String(order._id), error?.message);
      return { counted: true, earned, spent: used, historyMissing: true };
    }

    return { counted: true, earned, spent: used };
  } catch (error) {
    // Nothing changed yet: let it be counted again later (Count past orders counts any order left over).
    if (!balanceChanged) {
      await Order.updateOne({ _id: order._id }, { $set: { pointsCounted: false } }).catch(() => {});
    }
    throw error;
  }
};

// Orders not counted yet: completed before the points program, or a count that failed.
const pastOrdersToCount = () => Order.countDocuments({ status: 'Completed', pointsCounted: { $ne: true } });

const countPastOrders = async () => {
  const orders = await Order.find({
    $or: [
      { status: 'Completed', pointsCounted: { $ne: true } },
      { status: 'Cancelled', pointsCounted: { $ne: true }, pointsUsed: { $gt: 0 } }
    ]
  }).sort({ completedAt: 1, createdAt: 1 });

  let counted = 0;
  let points = 0;
  for (const order of orders) {
    const result = await settleOrderPoints(order, { pastOrder: true });
    if (result.counted && order.status === 'Completed') {
      counted += 1;
      points += result.earned || 0;
    }
  }
  // Customers whose last order was over a year ago: those points expire straight away.
  await expireDueAccounts();
  return { counted, points };
};

/* ---------- Customers & points page ---------- */

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const listAccounts = async (search = '') => {
  await expireDueAccounts();
  const text = String(search || '').trim().slice(0, 60);
  let filter = {};
  if (text) {
    const digits = text.replace(/\D/g, '').replace(/^0+/, '');
    filter = digits.length >= 3
      ? { phone: { $regex: escapeRegex(digits) } }
      : { name: { $regex: escapeRegex(text), $options: 'i' } };
  }
  const accounts = await PointsAccount.find(filter).sort({ balance: -1, updatedAt: -1 }).limit(300).lean();
  const [totals] = await PointsAccount.aggregate([
    { $group: { _id: null, customers: { $sum: 1 }, points: { $sum: '$balance' } } }
  ]);
  return {
    rules: RULES,
    customers: totals?.customers || 0,
    pointsOut: totals?.points || 0,
    pastOrdersToCount: await pastOrdersToCount(),
    accounts: accounts.map(describe)
  };
};

const accountDetail = async (phoneInput) => {
  const phone = phoneKey(phoneInput);
  if (!phone) throw createHttpError(400, 'Enter a phone number.');
  const account = await findAccount(phone);
  const entries = await PointsEntry.find({ phone }).sort({ createdAt: -1 }).limit(200).lean();
  return {
    rules: RULES,
    account: account ? describe(account) : { ...describe({ phone }), exists: false },
    entries
  };
};

// Add (positive) or remove (negative) points by hand, with a reason.
const adjustPoints = async (phoneInput, pointsInput, noteInput) => {
  const phone = phoneKey(phoneInput);
  const points = Math.trunc(Number(pointsInput));
  const note = String(noteInput || '').trim().slice(0, 200);
  if (!phone) throw createHttpError(400, 'Enter a phone number.');
  if (!Number.isFinite(points) || points === 0 || Math.abs(points) > 1000000) {
    throw createHttpError(400, 'Enter how many points to add or remove.');
  }
  if (!note) throw createHttpError(400, 'Write a short reason, so the history makes sense later.');

  if (points > 0) {
    // Old points expire first; points added by hand then last 12 months, like earned ones.
    await findAccount(phone);
    await PointsAccount.updateOne(
      { phone },
      {
        $inc: { balance: points },
        $max: { lastEarnedAt: new Date() },
        $setOnInsert: { displayPhone: String(phoneInput).trim() }
      },
      { upsert: true }
    );
  } else {
    const result = await PointsAccount.updateOne(
      { phone, $expr: { $gte: [{ $subtract: ['$balance', '$held'] }, -points] } },
      { $inc: { balance: points } }
    );
    if (!result?.modifiedCount) {
      throw createHttpError(400, "That's more than the customer has free (points held by pending orders can't be removed).");
    }
  }
  await PointsEntry.create({ phone, kind: 'adjust', points, note });
  return accountDetail(phone);
};

// Free points left held with no pending order using them (for example if ACE Admin closed
// in the moment between holding points and lowering the order's total). Held is set back to
// what this customer's pending orders actually use.
const freeStuckPoints = async (phoneInput) => {
  const phone = phoneKey(phoneInput);
  if (!phone) throw createHttpError(400, 'Enter a phone number.');
  const account = await PointsAccount.findOne({ phone }).lean();
  if (!account) throw createHttpError(404, 'This number has no points.');

  const pending = await Order.find({ status: 'Pending', pointsUsed: { $gt: 0 } }).lean();
  const inUse = pending
    .filter((order) => phoneKey(order.customer?.phone) === phone)
    .reduce((sum, order) => sum + (order.pointsUsed || 0), 0);
  const stuck = (account.held || 0) - inUse;

  if (stuck > 0) {
    const result = await PointsAccount.updateOne({ _id: account._id, held: account.held }, { $set: { held: inUse } });
    if (!result?.modifiedCount) throw createHttpError(409, "The customer's points changed. Try again.");
  }
  return { freed: Math.max(stuck, 0), ...(await accountDetail(phone)) };
};

module.exports = {
  freeStuckPoints,
  pointsOptionForOrder,
  usePointsOnOrder,
  removePointsFromOrder,
  settleOrderPoints,
  countPastOrders,
  pastOrdersToCount,
  listAccounts,
  accountDetail,
  adjustPoints,
  expireDueAccounts
};
