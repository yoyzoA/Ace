const mongoose = require('mongoose');

const specSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    value: { type: String, required: true }
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    price: { type: Number, required: true },
    // Discounted price. Only shown and charged when it's above 0 and below price; null = no sale.
    salePrice: { type: Number, min: 0, default: null },
    category: { type: String, required: true, trim: true },
    subcategory: { type: String, default: '', trim: true },
    brand: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    specs: { type: [specSchema], default: [] },
    images: { type: [String], default: [] },
    featured: { type: Boolean, default: false },
    // false = hidden from the public website (still visible in the admin app)
    published: { type: Boolean, default: true },
    // 'used' = second-hand item, shown in the Second-hand offer
    condition: { type: String, enum: ['new', 'used'], default: 'new' },
    stock: { type: Number, default: 0, min: 0 },
    reserved: { type: Number, default: 0, min: 0 }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Product', productSchema);
