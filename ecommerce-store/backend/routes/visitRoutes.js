const express = require('express');
const { recordVisit } = require('../controllers/visitController');

const router = express.Router();

// Sent as text/plain so browsers don't need a separate permission check first.
router.post('/', express.text({ type: '*/*', limit: '2kb' }), recordVisit);

module.exports = router;
