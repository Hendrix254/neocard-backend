// Test configuration for Neo Card™ Demo Backend

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const db = require('../database');

const app = express();
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  credentials: true
}));

// Rate limiting (disabled for tests)
if (process.env.NODE_ENV !== 'test') {
  const limiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
    max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // limit each IP to 100 requests per windowMs
    message: 'Too many requests from this IP, please try again later.'
  });
  app.use(limiter);
}

// Logging middleware
app.use(morgan('combined'));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    message: 'Neo Card™ Demo Backend is running',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development'
  });
});

// API routes
app.use('/v1', require('../routes/api'));

// User, hardware, fingerprint routes (for integration tests)
app.use('/v1/users', require('../routes/users'));
app.use('/v1/hardware', require('../routes/hardware'));
app.use('/v1/device', require('../routes/device'));
app.use('/v1/fingerprints', require('../routes/fingerprints'));
app.use('/v1/neocard', require('../routes/neocard'));
app.use('/v1/device-security', require('../routes/deviceSecurity'));
app.use('/v1/license', require('../routes/license'));
app.use('/v1/analytics', require('../routes/analytics'));
app.use('/v1', require('../routes/backup'));
app.use('/v1', require('../routes/templates'));
app.use('/v1/ai', require('../routes/ultraAi'));
app.use('/v1/app-builder', require('../routes/appBuilder'));
app.use('/v1/homework', require('../routes/homework'));
app.use('/v1/smartbook', require('../routes/smartbook'));

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    status: 'error',
    message: 'Endpoint not found',
    path: req.originalUrl
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    status: 'error',
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

module.exports = app;
