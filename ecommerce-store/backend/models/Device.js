const mongoose = require('mongoose');

// A phone with the ACE Admin app that wants order alerts.
// token is the address Firebase Cloud Messaging gives the app on that phone.
const deviceSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true },
    platform: { type: String, default: 'android' },
    label: { type: String, default: '' },
    lastSeenAt: { type: Date, default: Date.now },
    // Alerts go only to phones whose sign-in is still good: a new password or an ended
    // sign-in stops alerts to that phone (for example a lost phone).
    sessionVersion: { type: String, default: '' },
    sessionExpiresAt: { type: Date, default: null }
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('Device', deviceSchema, 'devices');
