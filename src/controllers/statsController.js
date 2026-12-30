const Task = require('../models/Task');

function lastNDaysKeys(n) {
  const keys = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

function csvEscape(val) {
  const str = String(val === undefined || val === null ? '' : val);
  if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

// GET /api/stats -> dashboard metrics for logged-in user
exports.getStats = async (req, res, next) => {
  try {
    const tasks = await Task.find({ user: req.user.id, deletedAt: null }).sort({ createdAt: -1 });
    const todayKey = new Date().toISOString().slice(0, 10);

    const byStatus = { pending: 0, 'in-progress': 0, completed: 0 };
    const byPriority = { low: 0, medium: 0, high: 0 };
    const byCategory = {};
    let overdueCount = 0;
    let bestStreak = 0;

    const map7 = Object.fromEntries(lastNDaysKeys(7).map((k) => [k, 0]));
    const map30 = Object.fromEntries(lastNDaysKeys(30).map((k) => [k, 0]));

    for (const t of tasks) {
      byStatus[t.status] = (byStatus[t.status] || 0) + 1;
      byPriority[t.priority || 'medium'] = (byPriority[t.priority || 'medium'] || 0) + 1;
      const cat = t.category || 'General';
      byCategory[cat] = (byCategory[cat] || 0) + 1;

      if (t.dueDate && t.status !== 'completed') {
        const dueKey = new Date(t.dueDate).toISOString().slice(0, 10);
        if (dueKey < todayKey) overdueCount += 1;
      }

      if (t.type === 'avoid' && t.streak) {
        bestStreak = Math.max(bestStreak, t.streak.current || 0, t.streak.best || 0);
      }

      if (t.status === 'completed' && t.completedAt) {
        const doneKey = new Date(t.completedAt).toISOString().slice(0, 10);
        if (Object.prototype.hasOwnProperty.call(map7, doneKey)) map7[doneKey] += 1;
        if (Object.prototype.hasOwnProperty.call(map30, doneKey)) map30[doneKey] += 1;
      }
    }

    const total = tasks.length;
    const completed = byStatus.completed;
    const completionRate = total ? Math.round((completed / total) * 100) : 0;

    res.status(200).json({
      success: true,
      data: {
        total,
        completed,
        completionRate,
        byStatus,
        byPriority,
        byCategory,
        overdueCount,
        bestStreak,
        completedLast7Days: Object.entries(map7).map(([date, count]) => ({ date, count })),
        completedLast30Days: Object.entries(map30).map(([date, count]) => ({ date, count })),
      },
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/export?format=csv|json -> export logged-in user's tasks
exports.exportTasks = async (req, res, next) => {
  try {
    const format = String(req.query.format || 'json').toLowerCase();
    if (format !== 'csv' && format !== 'json') {
      return res.status(400).json({ success: false, error: 'format must be csv or json' });
    }

    const tasks = await Task.find({ user: req.user.id, deletedAt: null }).sort({ createdAt: -1 });

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="anti-todo-tasks.json"');
      return res.status(200).send(JSON.stringify({ success: true, count: tasks.length, data: tasks }, null, 2));
    }

    const headers = ['id', 'title', 'description', 'type', 'status', 'priority', 'category', 'tags', 'dueDate', 'completedAt', 'createdAt'];
    const lines = [headers.join(',')];
    for (const t of tasks) {
      lines.push(
        [
          t._id,
          t.title,
          t.description,
          t.type,
          t.status,
          t.priority,
          t.category,
          (t.tags || []).join(';'),
          t.dueDate ? new Date(t.dueDate).toISOString().slice(0, 10) : '',
          t.completedAt ? new Date(t.completedAt).toISOString() : '',
          t.createdAt ? new Date(t.createdAt).toISOString() : '',
        ]
          .map(csvEscape)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="anti-todo-tasks.csv"');
    res.status(200).send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
};
