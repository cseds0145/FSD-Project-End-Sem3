process.env.NODE_ENV = 'test';
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Task = require('../src/models/Task');

let users = [];
let tasks = [];

beforeEach(() => {
  users = [];
  tasks = [];
  jest.spyOn(User.prototype, 'save').mockImplementation(async function () {
    users.push(this);
    return this;
  });
  jest.spyOn(User, 'findOne').mockImplementation(async (q = {}) =>
    users.find((u) => u.email === q.email) || null
  );
  jest.spyOn(User, 'find').mockImplementation(() => ({
    select: () => ({
      sort: async () => users,
    }),
  }));

  jest.spyOn(Task.prototype, 'save').mockImplementation(async function () {
    tasks.push(this);
    return this;
  });
  jest.spyOn(Task, 'find').mockImplementation((filter = {}) => ({
    sort: async () => tasks.filter((t) => (!filter.user || String(t.user) === String(filter.user))),
  }));
});

afterEach(() => jest.restoreAllMocks());

describe('Auth, Isolation & Admin RBAC', () => {
  test('registers user (always role=user), rejects duplicate email, logs in', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      username: 'Ansh',
      email: 'ansh@example.com',
      password: 'Password123',
      role: 'admin',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.role).toBe('user');

    const dup = await request(app).post('/api/auth/register').send({
      username: 'Ansh2',
      email: 'ansh@example.com',
      password: 'Password123',
    });
    expect(dup.status).toBe(409);

    const wrong = await request(app).post('/api/auth/login').send({
      email: 'ansh@example.com',
      password: 'wrong',
    });
    expect(wrong.status).toBe(401);

    const ok = await request(app).post('/api/auth/login').send({
      email: 'ansh@example.com',
      password: 'Password123',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
  });

  test('protects /api/tasks without token and isolates tasks per user', async () => {
    const unauth = await request(app).get('/api/tasks');
    expect(unauth.status).toBe(401);

    const u1 = await request(app).post('/api/auth/register').send({ username: 'U1', email: 'u1@example.com', password: 'Password123' });
    const u2 = await request(app).post('/api/auth/register').send({ username: 'U2', email: 'u2@example.com', password: 'Password123' });

    await request(app).post('/api/tasks').set('Authorization', 'Bearer ' + u1.body.token).send({ title: 'U1 secret task' });

    const u2List = await request(app).get('/api/tasks').set('Authorization', 'Bearer ' + u2.body.token);
    expect(u2List.status).toBe(200);
    expect(u2List.body.count).toBe(0);
  });

  test('blocks non-admin from /api/admin/users with 403 and allows admin', async () => {
    const u1 = await request(app).post('/api/auth/register').send({ username: 'Regular', email: 'reg@example.com', password: 'Password123' });
    const forbidden = await request(app).get('/api/admin/users').set('Authorization', 'Bearer ' + u1.body.token);
    expect(forbidden.status).toBe(403);

    users[0].role = 'admin';
    const adminLogin = await request(app).post('/api/auth/login').send({ email: 'reg@example.com', password: 'Password123' });
    const allowed = await request(app).get('/api/admin/users').set('Authorization', 'Bearer ' + adminLogin.body.token);
    expect(allowed.status).toBe(200);
    expect(allowed.body.count).toBe(1);
  });
});
