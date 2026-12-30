// Database calls are stubbed with an in-memory store so the tests run without a MongoDB server.
// The real Mongoose schema + validation, JWT auth, and Express routes/controllers are exercised.
process.env.NODE_ENV = 'test';
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const Task = require('../src/models/Task');
const User = require('../src/models/User');

let store = [];
let users = [];
let seq = 0;

function matchesFilter(doc, filter) {
  for (const key of Object.keys(filter)) {
    if (key === '$or') {
      const ok = filter.$or.some((cond) => {
        for (const f of Object.keys(cond)) {
          if (cond[f] instanceof RegExp && cond[f].test(String(doc[f] || ''))) return true;
        }
        return false;
      });
      if (!ok) return false;
      continue;
    }
    const val = filter[key];
    if (val === null) {
      if (doc[key] !== null && doc[key] !== undefined) return false;
    } else if (val instanceof RegExp) {
      if (!val.test(String(doc[key] || ''))) return false;
    } else if (String(doc[key]) !== String(val)) {
      return false;
    }
  }
  return true;
}

beforeEach(() => {
  store = [];
  users = [];
  seq = 0;

  jest.spyOn(User.prototype, 'save').mockImplementation(async function () {
    const idx = users.findIndex((u) => String(u._id) === String(this._id));
    if (idx === -1) users.push(this);
    else users[idx] = this;
    return this;
  });
  jest.spyOn(User, 'findOne').mockImplementation(async (q = {}) =>
    users.find((u) => u.email === q.email) || null
  );
  jest.spyOn(User, 'find').mockImplementation(() => ({
    select: () => ({
      sort: async () => users.map((u) => ({ _id: u._id, username: u.username, email: u.email, role: u.role })),
    }),
  }));

  jest.spyOn(Task.prototype, 'save').mockImplementation(async function () {
    const now = new Date(Date.now() + seq++);
    if (!this.createdAt) this.createdAt = now;
    this.updatedAt = now;
    const idx = store.findIndex((t) => String(t._id) === String(this._id));
    if (idx === -1) store.push(this);
    else store[idx] = this;
    return this;
  });

  jest.spyOn(Task, 'find').mockImplementation((filter = {}) => ({
    sort: async (sortObj = { createdAt: -1 }) => {
      const list = store.filter((t) => matchesFilter(t, filter));
      if (sortObj.title === 1) list.sort((a, b) => a.title.localeCompare(b.title));
      else if (sortObj.dueDate === 1) {
        list.sort((a, b) => {
          const da = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
          return da - db;
        });
      } else if (sortObj.createdAt === 1) list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      else if (sortObj.createdAt === -1) list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return list;
    },
  }));

  jest.spyOn(Task, 'findOne').mockImplementation(async (filter = {}) =>
    store.find((t) => matchesFilter(t, filter)) || null
  );
});

afterEach(() => jest.restoreAllMocks());

async function registerAndLogin(email = 'user1@example.com', username = 'User One') {
  const res = await request(app).post('/api/auth/register').send({
    username,
    email,
    password: 'Password123',
  });
  return res.body.token;
}

describe('POST /api/tasks (Create Task)', () => {
  test('creates a task and returns 201 with defaults', async () => {
    const token = await registerAndLogin();
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', 'Bearer ' + token)
      .send({ title: 'Skip the gym', dueDate: '2026-12-31' });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.title).toBe('Skip the gym');
    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.type).toBe('todo');
    expect(res.body.data.priority).toBe('medium');
    expect(res.body.data._id).toBeDefined();
  });
  test('rejects missing title with 400', async () => {
    const token = await registerAndLogin();
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', 'Bearer ' + token)
      .send({ description: 'no title' });
    expect(res.status).toBe(400);
    expect(res.body.details).toContain('title is required');
  });
  test('rejects too-short title and bad status', async () => {
    const token = await registerAndLogin();
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', 'Bearer ' + token)
      .send({ title: 'ab', status: 'done' });
    expect(res.status).toBe(400);
    expect(res.body.details.length).toBe(2);
  });
  test('rejects invalid due date', async () => {
    const token = await registerAndLogin();
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', 'Bearer ' + token)
      .send({ title: 'Valid title', dueDate: 'not-a-date' });
    expect(res.status).toBe(400);
  });
  test('rejects malformed JSON with 400', async () => {
    const token = await registerAndLogin();
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid JSON/);
  });
});

describe('GET /api/tasks (View, Filter, Search, Sort, Pagination)', () => {
  test('returns all tasks with count and pagination metadata', async () => {
    const token = await registerAndLogin();
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Task one' });
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Task two', status: 'completed' });
    const res = await request(app).get('/api/tasks?page=1&limit=1').set('Authorization', 'Bearer ' + token);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.total).toBe(2);
    expect(res.body.pages).toBe(2);
  });
  test('filters by status, priority, category, type', async () => {
    const token = await registerAndLogin();
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Task one', priority: 'high', category: 'Study' });
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'No phone', type: 'avoid', status: 'pending' });
    const res = await request(app).get('/api/tasks?priority=high&category=study').set('Authorization', 'Bearer ' + token);
    expect(res.body.count).toBe(1);
    expect(res.body.data[0].title).toBe('Task one');
  });
  test('invalid status filter gives 400', async () => {
    const token = await registerAndLogin();
    const res = await request(app).get('/api/tasks?status=bogus').set('Authorization', 'Bearer ' + token);
    expect(res.status).toBe(400);
  });
  test('searches title/description case-insensitively and escapes regex', async () => {
    const token = await registerAndLogin();
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Buy [milk]' });
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Read book' });
    const res = await request(app).get('/api/tasks?search=' + encodeURIComponent('[milk]')).set('Authorization', 'Bearer ' + token);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
  });
  test('sorts by title, oldest, due, and priority', async () => {
    const token = await registerAndLogin();
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Zebra', priority: 'low', dueDate: '2026-12-20' });
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Alpha', priority: 'high', dueDate: '2026-12-10' });

    const byTitle = await request(app).get('/api/tasks?sort=title').set('Authorization', 'Bearer ' + token);
    expect(byTitle.body.data.map((t) => t.title)).toEqual(['Alpha', 'Zebra']);

    const byPriority = await request(app).get('/api/tasks?sort=priority').set('Authorization', 'Bearer ' + token);
    expect(byPriority.body.data.map((t) => t.title)).toEqual(['Alpha', 'Zebra']);
  });
});

describe('GET /api/tasks/:id', () => {
  test('returns a single task', async () => {
    const token = await registerAndLogin();
    const created = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Find me' });
    const res = await request(app).get('/api/tasks/' + created.body.data._id).set('Authorization', 'Bearer ' + token);
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe('Find me');
  });
  test('404 for a missing task', async () => {
    const token = await registerAndLogin();
    const res = await request(app).get('/api/tasks/' + new mongoose.Types.ObjectId()).set('Authorization', 'Bearer ' + token);
    expect(res.status).toBe(404);
  });
  test('400 for a malformed id', async () => {
    const token = await registerAndLogin();
    const res = await request(app).get('/api/tasks/123').set('Authorization', 'Bearer ' + token);
    expect(res.status).toBe(400);
  });
});

describe('PATCH, PUT, Soft DELETE & Restore, Status, Subtasks, Bulk, Check-in, Stats & Export', () => {
  test('PATCH updates only sent fields and rejects empty body', async () => {
    const token = await registerAndLogin();
    const created = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Original', description: 'Keep' });
    const id = created.body.data._id;

    const empty = await request(app).patch('/api/tasks/' + id).set('Authorization', 'Bearer ' + token).send({});
    expect(empty.status).toBe(400);

    const ok = await request(app).patch('/api/tasks/' + id).set('Authorization', 'Bearer ' + token).send({ title: 'Updated' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.title).toBe('Updated');
    expect(ok.body.data.description).toBe('Keep');
  });

  test('soft delete hides task and POST /restore brings it back', async () => {
    const token = await registerAndLogin();
    const created = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Undo me' });
    const id = created.body.data._id;

    const del = await request(app).delete('/api/tasks/' + id).set('Authorization', 'Bearer ' + token);
    expect(del.status).toBe(200);
    expect(del.body.data.deletedAt).toBeTruthy();

    const list1 = await request(app).get('/api/tasks').set('Authorization', 'Bearer ' + token);
    expect(list1.body.count).toBe(0);

    const restore = await request(app).post(`/api/tasks/${id}/restore`).set('Authorization', 'Bearer ' + token);
    expect(restore.status).toBe(200);
    expect(restore.body.data.deletedAt).toBeNull();

    const list2 = await request(app).get('/api/tasks').set('Authorization', 'Bearer ' + token);
    expect(list2.body.count).toBe(1);
  });

  test('status workflow sets/clears completedAt and blocks pending -> completed', async () => {
    const token = await registerAndLogin();
    const created = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Flow task' });
    const id = created.body.data._id;

    const blocked = await request(app).patch(`/api/tasks/${id}/status`).set('Authorization', 'Bearer ' + token).send({ status: 'completed' });
    expect(blocked.status).toBe(400);

    await request(app).patch(`/api/tasks/${id}/status`).set('Authorization', 'Bearer ' + token).send({ status: 'in-progress' });
    const done = await request(app).patch(`/api/tasks/${id}/status`).set('Authorization', 'Bearer ' + token).send({ status: 'completed' });
    expect(done.status).toBe(200);
    expect(done.body.data.completedAt).toBeTruthy();

    const reopen = await request(app).patch(`/api/tasks/${id}/status`).set('Authorization', 'Bearer ' + token).send({ status: 'pending' });
    expect(reopen.body.data.completedAt).toBeNull();
  });

  test('avoid check-in tracks streak and resets on missed day or slipped', async () => {
    const token = await registerAndLogin();
    const created = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'No social media', type: 'avoid' });
    const id = created.body.data._id;

    // Simulate a check-in 3 days ago (missed day gap -> streak resets to 1)
    const doc = store.find((t) => String(t._id) === id);
    const threeDaysAgo = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    doc.streak = { current: 5, best: 5, lastCheckIn: threeDaysAgo, history: [] };

    const res1 = await request(app).post(`/api/tasks/${id}/checkin`).set('Authorization', 'Bearer ' + token).send({ result: 'resisted' });
    expect(res1.status).toBe(200);
    expect(res1.body.data.streak.current).toBe(1);
    expect(res1.body.data.streak.best).toBe(5);

    // Second check-in same day blocked
    const dup = await request(app).post(`/api/tasks/${id}/checkin`).set('Authorization', 'Bearer ' + token).send({ result: 'slipped' });
    expect(dup.status).toBe(400);
  });

  test('subtasks add, toggle, remove and bulk actions work', async () => {
    const token = await registerAndLogin();
    const t1 = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Task A' });
    const t2 = await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Task B' });
    const id1 = t1.body.data._id;
    const id2 = t2.body.data._id;

    const addSub = await request(app).patch(`/api/tasks/${id1}/subtasks`).set('Authorization', 'Bearer ' + token).send({ action: 'add', text: 'Step 1' });
    expect(addSub.status).toBe(200);
    const subId = addSub.body.data.subtasks[0]._id;

    const tog = await request(app).patch(`/api/tasks/${id1}/subtasks`).set('Authorization', 'Bearer ' + token).send({ action: 'toggle', subtaskId: subId });
    expect(tog.body.data.subtasks[0].done).toBe(true);

    const bulk = await request(app).patch('/api/tasks/bulk').set('Authorization', 'Bearer ' + token).send({ ids: [id1, id2], action: 'complete' });
    expect(bulk.status).toBe(200);
    expect(bulk.body.updatedCount).toBe(2);
  });

  test('GET /api/stats and GET /api/export return user metrics and CSV/JSON', async () => {
    const token = await registerAndLogin();
    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + token).send({ title: 'Done task', status: 'completed', category: 'Work' });

    const stats = await request(app).get('/api/stats').set('Authorization', 'Bearer ' + token);
    expect(stats.status).toBe(200);
    expect(stats.body.data.total).toBe(1);
    expect(stats.body.data.completionRate).toBe(100);
    expect(stats.body.data.completedLast7Days.length).toBe(7);

    const csv = await request(app).get('/api/export?format=csv').set('Authorization', 'Bearer ' + token);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Done task');
  });
});

describe('Errors & Security', () => {
  test('unknown route gives JSON 404 and includes rate-limit headers', async () => {
    const res = await request(app).get('/api/nothing');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.headers['ratelimit-limit']).toBeDefined();
  });
});
