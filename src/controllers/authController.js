const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'anti-todo-dev-secret-change-me';
const JWT_EXPIRES_IN = '7d';

function signToken(user) {
  return jwt.sign(
    {
      id: String(user._id),
      email: user.email,
      username: user.username,
      role: user.role || 'user',
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

function publicUser(u) {
  return {
    _id: u._id,
    username: u.username,
    email: u.email,
    role: u.role || 'user',
    createdAt: u.createdAt,
  };
}

// POST /api/auth/register
exports.register = async (req, res, next) => {
  try {
    const { username, email, password } = req.body || {};

    if (!password || String(password).length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: ['password must be at least 6 characters'],
      });
    }

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ success: false, error: 'Email is already registered' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    // Always create as standard user; admin promotion is explicit via npm run make-admin
    const user = new User({
      username,
      email: normalizedEmail,
      passwordHash,
      role: 'user',
    });
    await user.validate();
    await user.save();

    const token = signToken(user);
    res.status(201).json({ success: true, token, data: publicUser(user) });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({ success: false, error: 'Email is already registered' });
    }
    next(err);
  }
};

// POST /api/auth/login
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!normalizedEmail || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required' });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user || !(await bcrypt.compare(String(password), user.passwordHash))) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    const token = signToken(user);
    res.status(200).json({ success: true, token, data: publicUser(user) });
  } catch (err) {
    next(err);
  }
};

// GET /api/auth/me
exports.me = async (req, res) => {
  res.status(200).json({ success: true, data: req.user });
};
