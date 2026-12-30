const express = require('express');
const { protect } = require('../middleware/auth');
const {
  createTask,
  getTasks,
  getTaskById,
  updateTask,
  deleteTask,
  restoreTask,
  updateTaskStatus,
  checkInTask,
  updateSubtasks,
  bulkAction,
} = require('../controllers/taskController');

const router = express.Router();

// Protect all task routes so every user sees only their own tasks
router.use(protect);

router.route('/').post(createTask).get(getTasks);
router.patch('/bulk', bulkAction);
router.route('/:id').get(getTaskById).put(updateTask).patch(updateTask).delete(deleteTask);
router.patch('/:id/status', updateTaskStatus);
router.post('/:id/restore', restoreTask);
router.post('/:id/checkin', checkInTask);
router.patch('/:id/subtasks', updateSubtasks);

module.exports = router;
