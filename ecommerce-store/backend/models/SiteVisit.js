const mongoose = require('mongoose');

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

siteVisitSchema.index({ day: 1, kind: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('SiteVisit', siteVisitSchema, 'sitevisits');
