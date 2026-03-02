require('dotenv').config();

const mongoose = require('mongoose');
const createApp = require('./app');
const connectDB = require('./config/db');
const env = require('./config/env');
const logger = require('./utils/logger');

const app = createApp();
let server;

const shutdown = async (signal) => {
  logger.warn({ signal }, 'graceful-shutdown-start');

  if (!server) {
    process.exit(0);
  }

  server.close(async () => {
    logger.info('http-server-closed');
    try {
      await mongoose.connection.close(false);
      logger.info('mongo-connection-closed');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'mongo-close-failed');
      process.exit(1);
    }
  });

  setTimeout(() => {
    logger.error('graceful-shutdown-timeout');
    process.exit(1);
  }, 30000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'unhandled-rejection');
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught-exception');
  process.exit(1);
});

const start = async () => {
  await connectDB();
  server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'server-started');
  });
};

start().catch((err) => {
  if (err?.message?.startsWith('Invalid environment configuration:')) {
    logger.fatal({ message: err.message }, 'startup-failed-env');
  } else if (err?.code && String(err.code).startsWith('DB_')) {
    logger.fatal({ code: err.code, message: err.message }, 'startup-failed-db');
  } else {
    logger.fatal({ err }, 'startup-failed');
  }
  process.exit(1);
});
