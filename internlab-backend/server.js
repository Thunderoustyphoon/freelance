require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const { apiLimiter } = require('./middleware/rateLimiter');

// ── Routes ────────────────────────────────────────────────────────────────────
const authRoutes = require('./routes/auth');
const programRoutes = require('./routes/programs');
const progressRoutes = require('./routes/progress');

const app = express();

// ── Security Headers (FIX: Helmet.js) ────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
  crossOriginEmbedderPolicy: true,
  hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
}));

// ── CORS (FIX: specific origin, not wildcard) ─────────────────────────────────
const allowedOrigins = [
  process.env.ALLOWED_ORIGIN || 'https://www.yourdomain.com',
  ...(process.env.NODE_ENV === 'development' ? ['http://localhost:3000'] : []),
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS blocked: ${origin}`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json({ limit: '10kb' })); // FIX: Payload size limit
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// ── Global Rate Limiting ──────────────────────────────────────────────────────
app.use('/api', apiLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/programs', programRoutes);
app.use('/api/v1/progress', progressRoutes);

app.get('/api/v1/health', (req, res) => res.json({ status: 'ok', timestamp: new Date() }));

// ── 404 Handler ───────────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));

// ── Global Error Handler ──────────────────────────────────────────────────────
app.use(errorHandler);

// ── Graceful Shutdown (FIX: SIGTERM + SIGINT) ─────────────────────────────────
// In production (K8s, Heroku, etc.) SIGTERM is sent before container kill.
// We finish in-flight requests before closing DB connections.
const PORT = process.env.PORT || 5000;
let server;

const shutdown = async (signal) => {
  console.log(`\n[Shutdown] Received ${signal}. Graceful shutdown initiated...`);
  server.close(async () => {
    console.log('[Shutdown] HTTP server closed — no new connections accepted.');
    try {
      await mongoose.connection.close(false);
      console.log('[Shutdown] MongoDB connection closed. Exiting cleanly.');
      process.exit(0);
    } catch (err) {
      console.error('[Shutdown] Error closing MongoDB:', err);
      process.exit(1);
    }
  });

  // Force exit if shutdown takes too long
  setTimeout(() => {
    console.error('[Shutdown] Forced exit after timeout.');
    process.exit(1);
  }, 30000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// ── Unhandled Rejections & Exceptions ─────────────────────────────────────────
process.on('unhandledRejection', (reason) => {
  console.error('[Fatal] Unhandled Promise Rejection:', reason);
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  console.error('[Fatal] Uncaught Exception:', err);
  process.exit(1);
});

// ── Start ─────────────────────────────────────────────────────────────────────
const start = async () => {
  await connectDB();
  server = app.listen(PORT, () => {
    console.log(`[Server] Running on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
  });
};

start().catch(err => {
  console.error('[Startup] Failed to start server:', err);
  process.exit(1);
});
