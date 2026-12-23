const mongoose = require('mongoose');

// The history of one customer's points, newest last. points is positive for points in
// (earn, adjust up) and negative for points out (spend, expire, adjust down).
// kind: 'earn' (completed order), 'past-order' (counted from an order completed before the
// points program), 'spend' (used on a completed order), 'expire', 'adjust' (changed by hand).
const pointsEntrySchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, index: true },
    kind: { type: String, required: true, enum: ['earn', 'past-order', 'spend', 'expire', 'adjust'] },
    points: { type: Number, required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, default: null },
    note: { type: String, trim: true, default: '' }
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('PointsEntry', pointsEntrySchema);
