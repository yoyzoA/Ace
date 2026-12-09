const express = require('express');
const Category = require('../models/Category');
const Product = require('../models/Product');
const router = express.Router();

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/', async (req, res) => {
  try {
    const categories = await Category.find().sort({ name: 1 });
    res.json(categories);
  } catch (error) {
    res.status(500).json({ message: 'Failed to load categories.' });
  }
});

const cleanName = (value) => String(value || '').trim().slice(0, 80);

// Every category in use or on the list, with how many products (and shown products) it has.
router.get('/usage', async (req, res) => {
  try {
    const [listed, counts] = await Promise.all([
      Category.find().lean(),
      Product.aggregate([
        {
          $group: {
            _id: { $ifNull: ['$category', ''] },
            products: { $sum: 1 },
            shown: { $sum: { $cond: [{ $eq: ['$published', false] }, 0, 1] } }
          }
        }
      ])
    ]);
    const rows = new Map();
    counts.forEach((c) => rows.set(String(c._id), { name: String(c._id), products: c.products, shown: c.shown, listed: false }));
    listed.forEach((c) => {
      const row = rows.get(c.name) || { name: c.name, products: 0, shown: 0 };
      rows.set(c.name, { ...row, listed: true });
    });
    res.json([...rows.values()].sort((a, b) => a.name.localeCompare(b.name)));
  } catch (error) {
    res.status(500).json({ message: 'Failed to load categories.' });
  }
});

// Moves every product from one category to another and removes the old name.
router.post('/merge', async (req, res) => {
  try {
    const from = typeof req.body.from === 'string' ? req.body.from : null;
    const to = cleanName(req.body.to);
    if (from === null || !to) return res.status(400).json({ message: 'Choose the category to move from and the one to move to.' });
    if (from === to) return res.status(400).json({ message: 'Those are the same category.' });

    const result = await Product.updateMany({ category: from }, { $set: { category: to } });
    await Category.deleteOne({ name: from });
    const existing = await Category.findOne({ name: new RegExp(`^${escapeRegex(to)}$`, 'i') });
    if (!existing) await Category.create({ name: to });
    res.json({ moved: result.modifiedCount || 0, from, to });
  } catch (error) {
    res.status(500).json({ message: 'Failed to move the products.' });
  }
});

// Removes a category name that no product uses.
router.delete('/:name', async (req, res) => {
  try {
    const name = String(req.params.name);
    const used = await Product.countDocuments({ category: name });
    if (used) return res.status(409).json({ message: `${used} products still use this category. Move them first.` });
    await Category.deleteOne({ name });
    res.json({ removed: name });
  } catch (error) {
    res.status(500).json({ message: 'Failed to remove the category.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();

    if (!name) {
      return res.status(400).json({ message: 'Category name is required.' });
    }

    const existing = await Category.findOne({
      name: new RegExp(`^${escapeRegex(name)}$`, 'i')
    });

    if (existing) {
      return res.json(existing);
    }

    const category = await Category.create({ name });
    res.status(201).json(category);
  } catch (error) {
    res.status(500).json({ message: 'Failed to create category.' });
  }
});

module.exports = router;
