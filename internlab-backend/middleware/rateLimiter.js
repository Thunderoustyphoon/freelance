const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const Redis = require('ioredis');
const env = require('../config/env');

let redisClient = null;
if (env.REDIS_URL) {
  redisClient = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });
  redisClient.connect().catch(() => {});
}

/**
 * HELPER: Creates a fresh Store instance for each limiter
 * This prevents the "Store instance must not be shared" error.
 */
const getStore = (prefix) => {
  if (!redisClient) return undefined;
  return new RedisStore({
    sendCommand: (...args) => redisClient.call(...args),
    prefix: `rl-${prefix}:`, // Unique prefix per limiter
  });
};

const commonSettings = {
  standardHeaders: true,
  legacyHeaders: false,
};

const authLimiter = rateLimit({
  ...commonSettings,
  store: getStore('auth'), // <--- Unique Instance
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many requests. Please try again in 15 minutes.' },
  skipSuccessfulRequests: true,
});

const refreshLimiter = rateLimit({
  ...commonSettings,
  store: getStore('refresh'), // <--- Unique Instance
  windowMs: 60 * 1000,
  max: 20,
  message: { success: false, message: 'Too many token refresh requests.' },
});

const apiLimiter = rateLimit({
  ...commonSettings,
  store: getStore('api'), // <--- Unique Instance
  windowMs: 15 * 60 * 1000,
  max: 500,
  message: { success: false, message: 'Too many requests, slow down.' },
});

module.exports = { authLimiter, refreshLimiter, apiLimiter };
