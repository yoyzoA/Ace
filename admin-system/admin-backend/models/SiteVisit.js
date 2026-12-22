const mongoose = require('mongoose');

// Read-only here. The store server (ecommerce-store/backend) writes these counters when a
// website page is shown; ACE Admin only reads them for the Traffic page. Keep in step with
// ecommerce-store/backend/models/SiteVisit.js.

// One counter per day and thing counted, for example
// { day: '2026-12-12', kind: 'path', key: '/products', count: 42 }.
// kind is 'total' (key 'views' or 'visits'), 'path', 'source' or 'device'.
const siteVisitSchema = new mongoose.Schema(
  {
    day: { type: String, required: true },
    kind: { type: String, required: true, enum: ['total', 'path', 'source', 'device'] },
    key: { type: String, required: true },
    count: { type: Number, default: 0 }
  },
  { versionKey: false }
);

// The store server creates the { day, kind, key } index; ACE Admin never builds indexes here.
siteVisitSchema.set('autoIndex', false);

module.exports = mongoose.model('SiteVisit', siteVisitSchema, 'sitevisits');
