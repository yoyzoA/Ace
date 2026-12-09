const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true
    },
    price: {
      type: Number
    },
    // Discounted price. Only shown and charged when it's above 0 and below price; null = no sale.
    salePrice: {
      type: Number,
      min: 0,
      default: null
    },
    category: {
      type: String,
      trim: true
    },
    subcategory: {
      type: String,
      trim: true,
      default: ''
    },
    brand: {
      type: String,
      trim: true
    },
    description: {
      type: String,
      trim: true
    },
    specs: [
      {
        label: {
          type: String,
          trim: true
        },
        value: {
          type: String,
          trim: true
        },
        _id: false
      }
    ],
    images: {
      type: [String],
      default: []
    },
    featured: {
      type: Boolean,
      default: false
    },
    // false = hidden from the public website (still visible in the admin app)
    published: {
      type: Boolean,
      default: true
    },
    // 'used' = second-hand item, shown in the website's Second-hand offer
    condition: {
      type: String,
      enum: ['new', 'used'],
      default: 'new'
    },
    stock: {
      type: Number,
      default: 0,
      min: 0
    },
    reserved: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

module.exports = mongoose.model('Product', ProductSchema);
