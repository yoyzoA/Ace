const mongoose = require('mongoose');

// A phone with the ACE Admin app that wants order alerts.
// token is the address Firebase Cloud Messaging gives the app on that phone.
const deviceSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true },
    platform: { type: String, default: 'android' },
    label: { type: String, default: '' },
    lastSeenAt: { type: Date, default: Date.now }
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('Device', deviceSchema, 'devices');
