const mongoose = require('mongoose');
const Task = require('../models/Task');

const EDITABLE_FIELDS = [
  'title',
  'description',
  'type',
  'status',
  'priority',
  'category',
  'tags',
  'dueDate',
  'subtasks',
];

const SORT_OPTIONS = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  due: { dueDate: 1, createdAt: -1 },
  priority: { priority: 1, createdAt: -1 },
  title: { title: 1 },
};

const PRIORITY_RANK = { high: 1, medium: 2, low: 3 };

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  return tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 10);
}

function dayDiff(dateA, dateB) {
  const msA = Date.parse(dateA + 'T00:00:00Z');
  const msB = Date.parse(dateB + 'T00:00:00Z');
  return Math.round((msA - msB) / 86400000);
}

// POST /api/tasks -> create a task for the logged-in user
exports.createTask = async (req, res, next) => {
  try {
    const {
      title,
      description,
      type,
      status,
      priority,
      category,
      tags,
      dueDate,
      subtasks,
    } = req.body || {};

    const task = new Task({
      title,
      description,
      type,
      status,
      priority,
      category,
      tags: normalizeTags(tags),
      dueDate,
      subtasks: Array.isArray(subtasks) ? subtasks : [],
      completedAt: status === 'completed' ? new Date() : null,
      user: req.user.id,
    });

    await task.validate();
    await task.save();
    res.status(201).json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
};

// GET /api/tasks -> user's non-deleted tasks with filters, search, sort, pagination
exports.getTasks = async (req, res, next) => {
  try {
    const filter = { user: req.user.id, deletedAt: null };

    if (req.query.status) {
      if (!Task.STATUSES.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          error: 'status must be one of: ' + Task.STATUSES.join(', '),
        });
      }
      filter.status = req.query.status;
    }

    if (req.query.priority) {
      if (!Task.PRIORITIES.includes(req.query.priority)) {
        return res.status(400).json({
          success: false,
          error: 'priority must be one of: ' + Task.PRIORITIES.join(', '),
        });
      }
      filter.priority = req.query.priority;
    }

    if (req.query.type) {
      if (!Task.TYPES.includes(req.query.type)) {
        return res.status(400).json({
          success: false,
          error: 'type must be one of: ' + Task.TYPES.join(', '),
        });
      }
      filter.type = req.query.type;
    }

    if (req.query.category && req.query.category.trim()) {
      filter.category = new RegExp('^' + escapeRegex(req.query.category.trim()) + '$', 'i');
    }

    if (req.query.search && req.query.search.trim()) {
      const regex = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { category: regex }];
    }

    const sortKey = req.query.sort || 'newest';
    if (!SORT_OPTIONS[sortKey]) {
      return res.status(400).json({
        success: false,
        error: 'sort must be one of: ' + Object.keys(SORT_OPTIONS).join(', '),
      });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));

    let allMatching = await Task.find(filter).sort(SORT_OPTIONS[sortKey]);

    // Ensure semantic high > medium > low ordering when sort=priority
    if (sortKey === 'priority') {
      allMatching = [...allMatching].sort(
        (a, b) => (PRIORITY_RANK[a.priority] || 2) - (PRIORITY_RANK[b.priority] || 2)
      );
    }

    const total = allMatching.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    const data = allMatching.slice(start, start + limit);

    res.status(200).json({
      success: true,
      count: data.length,
      total,
      page,
      pages,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/tasks/:id -> one task owned by user
exports.getTaskById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }
    const task = await Task.findOne({ _id: req.params.id, user: req.user.id, deletedAt: null });
    if (!task) {
      return res.status(404).json({ success: false, error: 'Task not found' });
    }
    res.status(200).json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
};

// PUT /api/tasks/:id or PATCH /api/tasks/:id
exports.updateTask = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }

    const body = req.body || {};
    const isPatch = req.method === 'PATCH';

    if (isPatch) {
      const hasEditable = EDITABLE_FIELDS.some((field) =>
        Object.prototype.hasOwnProperty.call(body, field)
      );
      if (!hasEditable) {
        return res.status(400).json({ success: false, error: 'No fields to update' });
      }
    }

    const task = await Task.findOne({ _id: req.params.id, user: req.user.id, deletedAt: null });
    if (!task) {
      return res.status(404).json({ success: false, error: 'Task not found' });
    }

    if (isPatch) {
      EDITABLE_FIELDS.forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
          task[field] = field === 'tags' ? normalizeTags(body[field]) : body[field];
        }
      });
    } else {
      task.title = body.title;
      task.description = body.description !== undefined ? body.description : '';
      task.type = body.type !== undefined ? body.type : 'todo';
      task.status = body.status !== undefined ? body.status : 'pending';
      task.priority = body.priority !== undefined ? body.priority : 'medium';
      task.category = body.category !== undefined ? body.category : 'General';
      task.tags = body.tags !== undefined ? normalizeTags(body.tags) : [];
      task.dueDate = body.dueDate !== undefined ? body.dueDate : null;
      if (Array.isArray(body.subtasks)) task.subtasks = body.subtasks;
    }

    if (task.status === 'completed') {
      if (!task.completedAt) task.completedAt = new Date();
    } else {
      task.completedAt = null;
    }

    await task.validate();
    await task.save();
    res.status(200).json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
};

// DELETE /api/tasks/:id -> soft delete (sets deletedAt)
exports.deleteTask = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }
    const task = await Task.findOne({ _id: req.params.id, user: req.user.id, deletedAt: null });
    if (!task) {
      return res.status(404).json({ success: false, error: 'Task not found' });
    }
    task.deletedAt = new Date();
    await task.save();
    res.status(200).json({ success: true, message: 'Task deleted', data: task });
  } catch (err) {
    next(err);
  }
};

// POST /api/tasks/:id/restore -> undo soft delete
exports.restoreTask = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }
    const task = await Task.findOne({ _id: req.params.id, user: req.user.id });
    if (!task || !task.deletedAt) {
      return res.status(404).json({ success: false, error: 'Deleted task not found' });
    }
    task.deletedAt = null;
    await task.save();
    res.status(200).json({ success: true, message: 'Task restored', data: task });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/tasks/:id/status -> workflow transition
exports.updateTaskStatus = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }

    const { status } = req.body || {};
    if (!status || !Task.STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        error: 'status must be one of: ' + Task.STATUSES.join(', '),
      });
    }

    const task = await Task.findOne({ _id: req.params.id, user: req.user.id, deletedAt: null });
    if (!task) {
      return res.status(404).json({ success: false, error: 'Task not found' });
    }

    const allowed = Task.ALLOWED_TRANSITIONS[task.status] || [];
    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        error: `Cannot change status from ${task.status} to ${status}. Allowed: ${allowed.join(', ')}`,
      });
    }

    task.status = status;
    task.completedAt = status === 'completed' ? new Date() : null;

    await task.validate();
    await task.save();
    res.status(200).json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
};

// POST /api/tasks/:id/checkin -> daily check-in for "avoid" habits
exports.checkInTask = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }

    const { result } = req.body || {};
    if (result !== 'resisted' && result !== 'slipped') {
      return res.status(400).json({ success: false, error: 'result must be "resisted" or "slipped"' });
    }

    const task = await Task.findOne({ _id: req.params.id, user: req.user.id, deletedAt: null });
    if (!task) {
      return res.status(404).json({ success: false, error: 'Task not found' });
    }
    if (task.type !== 'avoid') {
      return res.status(400).json({ success: false, error: 'Check-in is only for avoid tasks' });
    }

    const today = new Date().toISOString().slice(0, 10);
    if (!task.streak) {
      task.streak = { current: 0, best: 0, lastCheckIn: null, history: [] };
    }

    if (task.streak.lastCheckIn === today) {
      return res.status(400).json({ success: false, error: 'Already checked in today' });
    }

    if (result === 'slipped') {
      task.streak.current = 0;
    } else {
      const last = task.streak.lastCheckIn;
      const isConsecutive = last && dayDiff(today, last) === 1;
      task.streak.current = isConsecutive ? (task.streak.current || 0) + 1 : 1;
      task.streak.best = Math.max(task.streak.best || 0, task.streak.current);
    }

    task.streak.lastCheckIn = today;
    task.streak.history.push({ date: today, result });
    if (task.streak.history.length > 60) {
      task.streak.history = task.streak.history.slice(-60);
    }

    await task.save();
    res.status(200).json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/tasks/:id/subtasks -> { action: 'add' | 'toggle' | 'remove', text?, subtaskId? }
exports.updateSubtasks = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: `Invalid id: ${req.params.id}` });
    }

    const { action, text, subtaskId } = req.body || {};
    if (!['add', 'toggle', 'remove'].includes(action)) {
      return res.status(400).json({ success: false, error: 'action must be add, toggle, or remove' });
    }

    const task = await Task.findOne({ _id: req.params.id, user: req.user.id, deletedAt: null });
    if (!task) {
      return res.status(404).json({ success: false, error: 'Task not found' });
    }

    if (action === 'add') {
      const trimmed = String(text || '').trim();
      if (!trimmed) {
        return res.status(400).json({ success: false, error: 'subtask text is required' });
      }
      task.subtasks.push({ text: trimmed, done: false });
    } else if (action === 'toggle') {
      const sub = task.subtasks.find((s) => String(s._id) === String(subtaskId));
      if (!sub) return res.status(404).json({ success: false, error: 'Subtask not found' });
      sub.done = !sub.done;
    } else if (action === 'remove') {
      const before = task.subtasks.length;
      task.subtasks = task.subtasks.filter((s) => String(s._id) !== String(subtaskId));
      if (task.subtasks.length === before) {
        return res.status(404).json({ success: false, error: 'Subtask not found' });
      }
    }

    await task.validate();
    await task.save();
    res.status(200).json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
};

// PATCH /api/tasks/bulk -> { ids: [], action: 'complete' | 'delete' | 'priority', value? }
exports.bulkAction = async (req, res, next) => {
  try {
    const { ids, action, value } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: 'ids array is required' });
    }
    if (!['complete', 'delete', 'priority'].includes(action)) {
      return res.status(400).json({ success: false, error: 'action must be complete, delete, or priority' });
    }
    if (action === 'priority' && !Task.PRIORITIES.includes(value)) {
      return res.status(400).json({
        success: false,
        error: 'value must be one of: ' + Task.PRIORITIES.join(', '),
      });
    }

    const validIds = ids.filter((id) => mongoose.isValidObjectId(id));
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid task ids provided' });
    }

    let updatedCount = 0;
    for (const id of validIds) {
      const task = await Task.findOne({ _id: id, user: req.user.id, deletedAt: null });
      if (!task) continue;
      if (action === 'complete') {
        task.status = 'completed';
        if (!task.completedAt) task.completedAt = new Date();
      } else if (action === 'delete') {
        task.deletedAt = new Date();
      } else if (action === 'priority') {
        task.priority = value;
      }
      await task.save();
      updatedCount += 1;
    }

    res.status(200).json({ success: true, updatedCount });
  } catch (err) {
    next(err);
  }
};
