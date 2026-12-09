const mongoose = require('mongoose');
const Product = require('../models/Product');

// Products are visible unless explicitly hidden (older documents have no field).
const VISIBLE = { published: { $ne: false } };

/*
  Customers only see whether a product is in stock, never how many units there are.
  Stock and reserved counts stay in the database for the admin app.
*/
const toPublic = (doc) => {
  const product = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const stock = Number(product.stock) || 0;
  const reserved = Number(product.reserved) || 0;
  delete product.stock;
  delete product.reserved;
  product.inStock = stock - reserved > 0;
  // only send a sale price that actually applies
  const sale = Number(product.salePrice);
  product.salePrice = product.salePrice !== null && product.salePrice !== undefined && sale > 0 && sale < Number(product.price) ? sale : null;
  return product;
};

const buildFilters = (query) => {
  const filters = { ...VISIBLE };

  if (typeof query.category === 'string' && query.category) {
    filters.category = query.category;
  }

  if (typeof query.subcategory === 'string' && query.subcategory) {
    filters.subcategory = query.subcategory;
  }

  if (typeof query.brand === 'string' && query.brand) {
    filters.brand = query.brand;
  }

  if (query.featured === 'true') {
    filters.featured = true;
  }

  if (query.minPrice || query.maxPrice) {
    filters.price = {};
    if (query.minPrice) {
      filters.price.$gte = Number(query.minPrice);
    }
    if (query.maxPrice) {
      filters.price.$lte = Number(query.maxPrice);
    }
  }

  return filters;
};

const getProducts = async (req, res) => {
  try {
    const filters = buildFilters(req.query);
    const products = await Product.find(filters).sort({ createdAt: -1 });

    res.json({ data: products.map(toPublic) });
  } catch (error) {
    console.error('Failed to fetch products', error);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
};

const getProductById = async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ error: 'Invalid product id' });
  }

  try {
    const product = await Product.findOne({ _id: id, ...VISIBLE });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    return res.json({ data: toPublic(product) });
  } catch (error) {
    console.error('Failed to fetch product', error);
    return res.status(500).json({ error: 'Failed to fetch product' });
  }
};

module.exports = {
  getProducts,
  getProductById
};
