const express = require('express');
const router = express.Router();
const { register, login, refresh, logout, logoutAll } = require('../controllers/authController');
const { authenticate } = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { authLimiter, refreshLimiter } = require('../middleware/rateLimiter');
const { registerSchema, loginSchema } = require('../validation/schemas');

router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/login', authLimiter, validate(loginSchema), login);
router.post('/refresh', refreshLimiter, refresh);
router.post('/logout', authenticate, logout);
router.post('/logout-all', authenticate, logoutAll);

module.exports = router;
