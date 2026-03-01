const rateLimit = require('express-rate-limit');

// FIX: Brute-force protection on auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,       // 15-minute window
  max: 10,                         // 10 attempts per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again in 15 minutes.' },
  skipSuccessfulRequests: true,    // Only count failed attempts
});

const refreshLimiter = rateLimit({
  windowMs: 60 * 1000,             // 1-minute window
  max: 20,                         // 20 refresh calls per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many token refresh requests.' },
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, slow down.' },
});

module.exports = { authLimiter, refreshLimiter, apiLimiter };
