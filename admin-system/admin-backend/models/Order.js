const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true },
    image: { type: String, default: '' },
    brand: { type: String, default: '' },
    category: { type: String, default: '' }
  },
  { _id: false }
);

const customerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    // Required for delivery orders (checked when the order is placed); empty for store pickup.
    location: { type: String, trim: true, default: '' },
    // Optional. Used only to email the customer about this order (ready, delivered, cancelled).
    email: { type: String, trim: true, lowercase: true, default: '' }
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    customer: { type: customerSchema, required: true },
    items: { type: [orderItemSchema], required: true },
    subtotal: { type: Number, required: true },
    // 'delivery' (we bring it, fee charged) or 'pickup' (collected at the store, no fee).
    // Orders from before pickup existed have no value saved and read as 'delivery'.
    deliveryMethod: { type: String, enum: ['delivery', 'pickup'], default: 'delivery' },
    deliveryFee: { type: Number, required: true, default: 5 },
    total: { type: Number, required: true },
    paymentMethod: { type: String, default: 'COD' },
    status: {
      type: String,
      enum: ['Pending', 'Completed', 'Cancelled'],
      default: 'Pending'
    },
    completedAt: { type: Date },
    // Set in ACE Admin when a pickup order is packed and waiting at the store.
    // The order stays Pending (stock stays held) until it is marked as picked up.
    readyAt: { type: Date, default: null },
    // ACE points (see admin-system/admin-backend/lib/points.js). The customer ticks
    // "use my points" at checkout (pointsRequested); staff apply them in ACE Admin after
    // confirming it's really that customer, which sets pointsUsed and pointsDiscount (USD)
    // and lowers the total. pointsEarned is set when the order is completed.
    // pointsCounted is set once the order's points are settled (earned and spent on
    // Completed, given back on Cancelled), so they are never counted twice.
    pointsRequested: { type: Boolean, default: false },
    pointsUsed: { type: Number, default: 0 },
    pointsDiscount: { type: Number, default: 0 },
    pointsEarned: { type: Number, default: 0 },
    pointsCounted: { type: Boolean, default: false }
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('Order', orderSchema);
