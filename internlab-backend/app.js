require('dotenv').config();

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const Sentry = require('@sentry/node');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const errorHandler = require('./middleware/errorHandler');
const requestContext = require('./middleware/requestContext');
const metricsMiddleware = require('./middleware/metrics');
const { apiLimiter } = require('./middleware/rateLimiter');
const { client } = require('./utils/metrics');
const openApiSpec = require('./docs/openapi.json');

require('./models/ProgramEnrollment');

const authRoutes = require('./routes/auth');
const programRoutes = require('./routes/programs');
const progressRoutes = require('./routes/progress');

const createApp = () => {
  const app = express();

  if (env.SENTRY_DSN) {
    Sentry.init({
      dsn: env.SENTRY_DSN,
      tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
      environment: env.NODE_ENV,
    });
    app.use(Sentry.Handlers.requestHandler());
  }

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(requestContext);
  app.use(metricsMiddleware);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
        },
      },
      crossOriginEmbedderPolicy: true,
      hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
    })
  );

  const allowedOrigins = [
    env.ALLOWED_ORIGIN || 'https://www.yourdomain.com',
    ...(env.NODE_ENV === 'development' ? ['http://localhost:5000'] : []),
  ];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`CORS blocked: ${origin}`));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id'],
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '10kb' }));
  app.use(express.urlencoded({ extended: true, limit: '10kb' }));

  app.use('/api', apiLimiter);

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/programs', programRoutes);
  app.use('/api/v1/progress', progressRoutes);

  app.get('/api/v1/health/live', (req, res) => {
    res.json({ status: 'live', timestamp: new Date().toISOString() });
  });

  app.get('/api/v1/health/ready', async (req, res) => {
    const isMongoReady = mongoose.connection.readyState === 1;
    if (!isMongoReady) {
      return res.status(503).json({ status: 'not_ready', mongo: 'disconnected' });
    }

    try {
      await mongoose.connection.db.admin().ping();
      return res.json({ status: 'ready', mongo: 'ok', timestamp: new Date().toISOString() });
    } catch {
      return res.status(503).json({ status: 'not_ready', mongo: 'unreachable' });
    }
  });

  app.get('/api/v1/metrics', async (req, res) => {
    res.set('Content-Type', client.register.contentType);
    res.end(await client.register.metrics());
  });

  app.get('/api/v1/openapi.json', (req, res) => {
    res.json(openApiSpec);
  });

  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, { explorer: true }));

  app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));

  if (env.SENTRY_DSN) {
    app.use(Sentry.Handlers.errorHandler());
  }

  app.use(errorHandler);

  return app;
};

module.exports = createApp;

