require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../src/models/User');
const Task = require('../src/models/Task');

function daysAgo(n) {
  return new Date(Date.now() - n * 86400000);
}

function dateKey(n) {
  return daysAgo(n).toISOString().slice(0, 10);
}

async function seed() {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/anti_todo';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB for seeding...');

  let user = await User.findOne({ email: 'demo@example.com' });
  if (!user) {
    const passwordHash = await bcrypt.hash('Demo@1234', 10);
    user = await User.create({
      username: 'Demo Student',
      email: 'demo@example.com',
      passwordHash,
      role: 'user',
    });
  }

  await Task.deleteMany({ user: user._id });

  const sampleTasks = [
    // Overdue todos
    { title: 'Submit DBMS lab record', description: 'Export SQL outputs to PDF', priority: 'high', category: 'College', status: 'pending', dueDate: daysAgo(2), tags: ['lab', 'urgent'] },
    { title: 'Reply to internship email', description: 'Confirm interview slot', priority: 'high', category: 'Career', status: 'in-progress', dueDate: daysAgo(1), tags: ['email'] },
    // Due today / upcoming
    { title: 'Prepare FSD viva slides', description: 'Cover architecture & 3D view', priority: 'high', category: 'College', status: 'in-progress', dueDate: new Date(), subtasks: [{ text: 'Draw architecture diagram', done: true }, { text: 'Test Swagger endpoints', done: false }] },
    { title: 'Buy coffee beans', description: 'Medium roast', priority: 'low', category: 'Errands', status: 'pending', dueDate: new Date() },
    { title: 'Practice 3 LeetCode mediums', priority: 'medium', category: 'Career', status: 'pending', dueDate: daysAgo(-2), tags: ['dsa'] },
    { title: 'Clean desk cables', priority: 'low', category: 'Home', status: 'pending', dueDate: daysAgo(-4) },
    { title: 'Review OS scheduling notes', priority: 'medium', category: 'College', status: 'in-progress', dueDate: daysAgo(-1) },
    { title: 'Update resume project bullet', priority: 'medium', category: 'Career', status: 'pending', dueDate: daysAgo(-3) },
    { title: 'Water balcony plants', priority: 'low', category: 'Home', status: 'pending', dueDate: daysAgo(-1) },
    { title: 'Read 20 pages of Clean Code', priority: 'medium', category: 'Study', status: 'in-progress', dueDate: daysAgo(-5) },
    // Avoid habits
    {
      title: 'Do not check phone in class',
      description: 'Keep phone in bag during lectures',
      type: 'avoid',
      priority: 'high',
      category: 'Focus',
      streak: {
        current: 6,
        best: 9,
        lastCheckIn: dateKey(1),
        history: [1, 2, 3, 4, 5, 6].map((d) => ({ date: dateKey(d), result: 'resisted' })),
      },
    },
    {
      title: 'No late-night doomscrolling',
      description: 'Put phone on charger outside bed after 11 PM',
      type: 'avoid',
      priority: 'medium',
      category: 'Health',
      streak: {
        current: 3,
        best: 7,
        lastCheckIn: dateKey(1),
        history: [
          { date: dateKey(5), result: 'slipped' },
          { date: dateKey(3), result: 'resisted' },
          { date: dateKey(2), result: 'resisted' },
          { date: dateKey(1), result: 'resisted' },
        ],
      },
    },
    {
      title: 'Avoid sugary soda',
      type: 'avoid',
      priority: 'low',
      category: 'Health',
      streak: {
        current: 4,
        best: 4,
        lastCheckIn: dateKey(1),
        history: [1, 2, 3, 4].map((d) => ({ date: dateKey(d), result: 'resisted' })),
      },
    },
    // Completed across last 30 days
    { title: 'Set up Express skeleton', priority: 'high', category: 'College', status: 'completed', completedAt: daysAgo(0) },
    { title: 'Write Mongoose Task schema', priority: 'high', category: 'College', status: 'completed', completedAt: daysAgo(1) },
    { title: 'Add Jest + Supertest suite', priority: 'medium', category: 'College', status: 'completed', completedAt: daysAgo(2) },
    { title: 'Pay hostel Wi-Fi bill', priority: 'high', category: 'Errands', status: 'completed', completedAt: daysAgo(3) },
    { title: 'Morning 3km run', priority: 'medium', category: 'Health', status: 'completed', completedAt: daysAgo(4) },
    { title: 'Push repo to GitHub', priority: 'medium', category: 'College', status: 'completed', completedAt: daysAgo(6) },
    { title: 'Backup laptop photos', priority: 'low', category: 'Home', status: 'completed', completedAt: daysAgo(8) },
    { title: 'Finish CN assignment', priority: 'high', category: 'College', status: 'completed', completedAt: daysAgo(11) },
    { title: 'Order new notebook', priority: 'low', category: 'Errands', status: 'completed', completedAt: daysAgo(14) },
    { title: 'Refactor error handler', priority: 'medium', category: 'Study', status: 'completed', completedAt: daysAgo(18) },
    { title: 'Fix CSS grid on mobile', priority: 'medium', category: 'Study', status: 'completed', completedAt: daysAgo(22) },
    { title: 'Install MongoDB Compass', priority: 'low', category: 'Study', status: 'completed', completedAt: daysAgo(26) },
  ];

  await Task.insertMany(sampleTasks.map((t) => ({ ...t, user: user._id })));
  console.log(`Seeded demo user (demo@example.com / Demo@1234) with ${sampleTasks.length} tasks.`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
