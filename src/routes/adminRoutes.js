const express = require('express');
const { getAllUsers, getAllTasks } = require('../controllers/adminController');
const { protect, requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.use(protect, requireAdmin);
router.get('/users', getAllUsers);
router.get('/tasks', getAllTasks);

module.exports = router;
