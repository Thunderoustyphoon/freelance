const express = require('express');
const router = express.Router();
const {
  register,
  verifyEmail,
  resendVerification,
  login,
  refresh,
  forgotPassword,
  resetPassword,
  setupMfa,
  enableMfa,
  disableMfa,
  provisionUser,
  logout,
  logoutAll,
  verifyMfaLogin,
} = require('../controllers/authController');
const { authenticate, authorize } = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { authLimiter, refreshLimiter } = require('../middleware/rateLimiter');
const {
  registerSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  mfaVerifySchema,
  provisionUserSchema,
} = require('../validation/schemas');

router.post('/register', authLimiter, validate({ body: registerSchema }), register);
router.post('/verify-email', authLimiter, validate({ body: verifyEmailSchema }), verifyEmail);
router.post('/resend-verification', authLimiter, validate({ body: resendVerificationSchema }), resendVerification);
router.post('/login', authLimiter, validate({ body: loginSchema }), login);
router.post('/refresh', refreshLimiter, refresh);
router.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), forgotPassword);
router.post('/reset-password', authLimiter, validate({ body: resetPasswordSchema }), resetPassword);

router.post('/mfa/setup', authenticate, setupMfa);
router.post('/mfa/enable', authenticate, validate({ body: mfaVerifySchema }), enableMfa);
router.post('/mfa/disable', authenticate, validate({ body: mfaVerifySchema }), disableMfa);

router.post('/provision-user', authenticate, authorize('admin'), validate({ body: provisionUserSchema }), provisionUser);
router.post('/logout', authenticate, logout);
router.post('/logout-all', authenticate, logoutAll);
// This route completes the login process after password verification
router.post('/mfa/verify-login', validate(mfaVerifySchema), verifyMfaLogin);

module.exports = router;
