const express = require('express');
const { protect } = require('../middleware/auth');
const { getStats, exportTasks } = require('../controllers/statsController');

const router = express.Router();

router.get('/stats', protect, getStats);
router.get('/export', protect, exportTasks);

module.exports = router;
