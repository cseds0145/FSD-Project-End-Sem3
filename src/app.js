const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const morgan = require('morgan');
const swaggerUi = require('swagger-ui-express');
const openapiSpec = require('./openapi.json');

const sanitizeMongo = require('./middleware/sanitize');
const taskRoutes = require('./routes/taskRoutes');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const statsRoutes = require('./routes/statsRoutes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// Security headers (CSP disabled so inline scripts and local ES modules work cleanly)
app.use(helmet({ contentSecurityPolicy: false }));

// CORS configured from .env
const corsOrigin = process.env.CORS_ORIGIN;
app.use(
  cors({
    origin: !corsOrigin || corsOrigin === '*' ? true : corsOrigin.split(',').map((s) => s.trim()),
  })
);

// Request logging in development
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Body parser with size limit + Mongo operator sanitization
app.use(express.json({ limit: '100kb' }));
app.use(sanitizeMongo);

// Rate limiting: general /api limiter and stricter /api/auth limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please try again later' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many auth attempts, please try again later' },
});

app.use('/api', apiLimiter);
app.use('/api/auth', authLimiter);

// Health check
app.get('/', (req, res) => {
  res.json({ success: true, message: 'Anti To-Do List API is running', version: '1.0.0' });
});

// Serve frontend and local vendor libraries (Three.js + Chart.js) offline
app.use('/app', express.static(path.join(__dirname, '..', 'public')));
app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three')));
app.use('/vendor/chartjs', express.static(path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist')));
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
});

// API routes & Swagger docs
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapiSpec));
app.use('/api/auth', authRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', statsRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
