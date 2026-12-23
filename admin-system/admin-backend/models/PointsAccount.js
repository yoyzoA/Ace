const mongoose = require('mongoose');

// One ACE points balance per customer phone number (see lib/points.js for the rules).
// phone is the key from phoneKey(), e.g. '96176747949'. Only ACE Admin reads or writes these.
const pointsAccountSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, unique: true, trim: true },
    // The name and number from the customer's latest order, to show in ACE Admin.
    name: { type: String, trim: true, default: '' },
    displayPhone: { type: String, trim: true, default: '' },
    // All points the customer has, including any held.
    balance: { type: Number, default: 0, min: 0 },
    // Points set aside for pending orders. Free to spend = balance - held.
    held: { type: Number, default: 0, min: 0 },
    // When they last earned points (their last completed order). Points expire 12 months later.
    lastEarnedAt: { type: Date, default: null }
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('PointsAccount', pointsAccountSchema);
