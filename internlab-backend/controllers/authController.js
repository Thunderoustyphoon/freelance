const crypto = require('crypto');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const User = require('../models/User');
const { AppError } = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const logger = require('../utils/logger');
const { notifyEmail } = require('../utils/notify');
const { v4: uuidv4 } = require('uuid');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  parseExpiry,
} = require('../utils/jwt');

const GRACE_PERIOD_MS = 30 * 1000;
const EMAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

const getRefreshCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d'),
});

const setRefreshCookie = (res, token) => {
  res.cookie('refreshToken', token, getRefreshCookieOptions());
};

const clearRefreshCookie = (res) => {
  res.clearCookie('refreshToken', getRefreshCookieOptions());
};

const createOpaqueToken = () => crypto.randomBytes(32).toString('hex');

const createEmailVerificationArtifacts = () => {
  const token = createOpaqueToken();
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + EMAIL_TOKEN_TTL_MS),
  };
};

const createPasswordResetArtifacts = () => {
  const token = createOpaqueToken();
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
  };
};

const sendVerificationEmail = async (email, token) => {
  await notifyEmail({
    to: email,
    subject: 'Verify your email',
    body: `Use this token to verify your account: ${token}`,
  });
};

const sendPasswordResetEmail = async (email, token) => {
  await notifyEmail({
    to: email,
    subject: 'Reset your password',
    body: `Use this token to reset your password: ${token}`,
  });
};

const issueSession = async (user, res) => {
  const accessToken = signAccessToken(user._id, user.role);
  const family = crypto.randomUUID();
  const refreshToken = signRefreshToken(user._id, family);
  const expiryMs = parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d');

  user.refreshTokens.push({
    token: hashToken(refreshToken),
    family,
    expiresAt: new Date(Date.now() + expiryMs),
  });
  user.lastLoginAt = new Date();
  await user.save();

  setRefreshCookie(res, refreshToken);
  return accessToken;
};

exports.register = asyncHandler(async (req, res, next) => {
  const { name, email, password } = req.body;

  const existing = await User.findOne({ email });
  if (existing) return next(new AppError(409,'Email already registered'));

  const verification = createEmailVerificationArtifacts();

  const user = await User.create({
    name,
    email,
    password,
    role: 'intern',
    emailVerificationTokenHash: verification.tokenHash,
    emailVerificationExpiresAt: verification.expiresAt,
  });

  await sendVerificationEmail(user.email, verification.token);

  res.status(201).json({
    success: true,
    message: 'Account created. Verify email to activate login.',
    ...(process.env.NODE_ENV !== 'production' && { verificationToken: verification.token }),
  });
});

exports.verifyEmail = asyncHandler(async (req, res, next) => {
  const tokenHash = hashToken(req.body.token);
  const user = await User.findOne({
    emailVerificationTokenHash: tokenHash,
    emailVerificationExpiresAt: { $gt: new Date() },
  }).select('+emailVerificationTokenHash +emailVerificationExpiresAt');

  if (!user) return next(new AppError(400,'Invalid or expired verification token'));

  user.emailVerified = true;
  user.emailVerificationTokenHash = undefined;
  user.emailVerificationExpiresAt = undefined;
  await user.save();

  res.json({ success: true, message: 'Email verified successfully' });
});

exports.resendVerification = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email }).select('+emailVerificationTokenHash +emailVerificationExpiresAt');

  if (!user || user.emailVerified) {
    return res.json({ success: true, message: 'If an account exists, a verification email has been sent.' });
  }

  const verification = createEmailVerificationArtifacts();
  user.emailVerificationTokenHash = verification.tokenHash;
  user.emailVerificationExpiresAt = verification.expiresAt;
  await user.save();

  await sendVerificationEmail(user.email, verification.token);

  return res.json({
    success: true,
    message: 'Verification email sent',
    ...(process.env.NODE_ENV !== 'production' && { verificationToken: verification.token }),
  });
});

exports.login = asyncHandler(async (req, res, next) => {
  const { email, password, mfaToken } = req.body;

  const user = await User.findOne({ email }).select('+password +mfaSecret');
  if (!user || !user.isActive) return next(new AppError(401,'Invalid credentials'));

  const isMatch = await user.comparePassword(password, user.password);
  if (!isMatch) return next(new AppError(401,'Invalid credentials'));

  if (!user.emailVerified) return next(new AppError(403,'Email is not verified'));

  if (user.mfaEnabled) {
    if (!mfaToken) return next(new AppError(401,'MFA token is required'));
    const isValidMfa = speakeasy.totp.verify({
      secret: user.mfaSecret,
      encoding: 'base32',
      token: mfaToken,
      window: 1,
    });
    if (!isValidMfa) return next(new AppError(401,'Invalid MFA token'));
  }

  const accessToken = await issueSession(user, res);

  res.json({
    success: true,
    data: {
      accessToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerified,
        mfaEnabled: user.mfaEnabled,
      },
    },
  });
});

exports.refresh = asyncHandler(async (req, res, next) => {
  const incomingToken = req.cookies?.refreshToken;
  if (!incomingToken) return next(new AppError(401,'No refresh token provided'));

  let payload;
  try {
    payload = verifyRefreshToken(incomingToken);
  } catch {
    return next(new AppError(401,'Invalid refresh token'));
  }

  const { sub: userId, family } = payload;
  const hashedIncoming = hashToken(incomingToken);
  const now = new Date();

  const newRefreshToken = signRefreshToken(userId, family);
  const expiryMs = parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d');

  const rotated = await User.findOneAndUpdate(
    {
      _id: userId,
      isActive: true,
      refreshTokens: {
        $elemMatch: {
          token: hashedIncoming,
          family,
          revoked: false,
          expiresAt: { $gt: now },
        },
      },
    },
    {
      $set: {
        'refreshTokens.$[matched].revoked': true,
        'refreshTokens.$[matched].gracePeriodUntil': new Date(now.getTime() + GRACE_PERIOD_MS),
      },
      $push: {
        refreshTokens: {
          token: hashToken(newRefreshToken),
          family,
          expiresAt: new Date(Date.now() + expiryMs),
        },
      },
    },
    {
      new: true,
      arrayFilters: [{ 'matched.token': hashedIncoming, 'matched.family': family, 'matched.revoked': false }],
      select: '+refreshTokens role isActive',
    }
  );

  if (rotated) {
    const accessToken = signAccessToken(rotated._id, rotated.role);
    setRefreshCookie(res, newRefreshToken);
    return res.json({ success: true, data: { accessToken } });
  }

  const user = await User.findById(userId).select('+refreshTokens role isActive');
  if (!user || !user.isActive) return next(new AppError(401,'User not found'));

  const tokenRecord = user.refreshTokens.find((t) => t.token === hashedIncoming && t.family === family);

  if (!tokenRecord) {
    user.refreshTokens = user.refreshTokens.filter((t) => t.family !== family);
    await user.save();
    return next(new AppError(401,'Refresh token reuse detected. All sessions invalidated.'));
  }

  if (tokenRecord.revoked && tokenRecord.gracePeriodUntil && tokenRecord.gracePeriodUntil > now) {
    const accessToken = signAccessToken(user._id, user.role);
    return res.json({ success: true, data: { accessToken } });
  }

  user.refreshTokens = user.refreshTokens.filter((t) => t.family !== family);
  await user.save();
  return next(new AppError(401,'Refresh token already used. Session terminated.'));
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email }).select('+passwordResetTokenHash +passwordResetExpiresAt');

  if (!user) {
    return res.json({ success: true, message: 'If an account exists, reset instructions have been sent.' });
  }

  const reset = createPasswordResetArtifacts();
  user.passwordResetTokenHash = reset.tokenHash;
  user.passwordResetExpiresAt = reset.expiresAt;
  await user.save();

  await sendPasswordResetEmail(user.email, reset.token);

  return res.json({
    success: true,
    message: 'If an account exists, reset instructions have been sent.',
    ...(process.env.NODE_ENV !== 'production' && { resetToken: reset.token }),
  });
});

exports.resetPassword = asyncHandler(async (req, res, next) => {
  const tokenHash = hashToken(req.body.token);
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpiresAt');

  if (!user) return next(new AppError(400,'Invalid or expired reset token'));

  user.password = req.body.password;
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  user.refreshTokens = [];
  await user.save();

  clearRefreshCookie(res);
  return res.json({ success: true, message: 'Password reset successful. Please login again.' });
});

exports.setupMfa = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user._id).select('+mfaSecret mfaEnabled');

  // Prevent generating a new secret if MFA is already active
  if (user.mfaEnabled) {
    return next(new AppError(400, 'MFA is already enabled. Disable it first to reset.'));
  }

  const secret = speakeasy.generateSecret({
    name: `Internlab (${user.email})`,
    issuer: 'Internlab',
  });

  user.mfaSecret = secret.base32;
  user.mfaEnabled = false; // Remains false until verified via /enable
  await user.save();

  const qrCodeDataUrl = await qrcode.toDataURL(secret.otpauth_url);

  res.json({
    success: true,
    data: {
      // Only reveal the raw secret in non-production for debugging
      secret: process.env.NODE_ENV === 'production' ? undefined : secret.base32,
      otpauthUrl: secret.otpauth_url,
      qrCodeDataUrl,
    },
  });
});

exports.enableMfa = asyncHandler(async (req, res, next) => {
  // 1. Include refreshTokens to prevent the pre-save middleware from crashing
  const user = await User.findById(req.user._id).select('+mfaSecret mfaEnabled refreshTokens');
  
  if (!user?.mfaSecret) return next(new AppError(400, 'MFA setup is required first'));
  if (user.mfaEnabled) return next(new AppError(400, 'MFA is already enabled'));

  // 2. Sanitize: Remove spaces or dashes if the user/app added them
  const cleanCode = req.body.code.replace(/\s|-/g, '');

  const isValid = speakeasy.totp.verify({
    secret: user.mfaSecret,
    encoding: 'base32',
    token: cleanCode, 
    window: 4, // INCREASED: Allows for ~90 seconds of clock drift (more like GitHub)
  });

  if (!isValid) {
    return next(new AppError(400, 'Invalid MFA code. Please ensure your phone time is synced.'));
  }

  user.mfaEnabled = true;
  await user.save(); // Now safe because we selected refreshTokens above

  res.json({ success: true, message: 'MFA enabled successfully' });
});

exports.disableMfa = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user._id).select('+mfaSecret mfaEnabled');
  
  if (!user?.mfaEnabled) return next(new AppError(400, 'MFA is not enabled'));

  // CHANGED: Use req.body.code to match Zod and Swagger
  const isValid = speakeasy.totp.verify({
    secret: user.mfaSecret,
    encoding: 'base32',
    token: req.body.code,
    window: 1,
  });

  if (!isValid) return next(new AppError(400, 'Invalid MFA code'));

  // Reset MFA fields
  user.mfaEnabled = false;
  user.mfaSecret = undefined; 
  await user.save();

  res.json({ success: true, message: 'MFA disabled successfully' });
});

exports.provisionUser = asyncHandler(async (req, res, next) => {
  const { name, email, role, password } = req.body;

  const existing = await User.findOne({ email });
  if (existing) return next(new AppError(409,'Email already registered'));

  const generatedPassword = password || crypto.randomBytes(10).toString('base64url');
  const user = await User.create({
    name,
    email,
    role,
    password: generatedPassword,
    emailVerified: true,
  });

  logger.info({ actor: req.user._id.toString(), createdUser: user._id.toString(), role }, 'admin-user-provisioned');

  res.status(201).json({
    success: true,
    data: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      ...(password ? {} : { temporaryPassword: generatedPassword }),
    },
  });
});

exports.logout = asyncHandler(async (req, res) => {
  const incomingToken = req.cookies?.refreshToken;

  if (incomingToken && req.user) {
    const hashed = hashToken(incomingToken);
    const user = await User.findById(req.user._id).select('+refreshTokens');
    if (user) {
      user.refreshTokens = user.refreshTokens.filter((t) => t.token !== hashed);
      await user.save();
    }
  }

  clearRefreshCookie(res);
  res.json({ success: true, message: 'Logged out successfully' });
});

exports.logoutAll = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+refreshTokens');
  user.refreshTokens = [];
  await user.save();
  clearRefreshCookie(res);
  res.json({ success: true, message: 'Logged out from all devices' });
});

exports.verifyMfaLogin = asyncHandler(async (req, res, next) => {
  // Add this log to see the RAW body before destructuring
  console.log("RAW BODY RECEIVED:", req.body); 

  const { email, code } = req.body;
  
  // ... rest of your logic
  
  // DEBUG LOGS
  console.log("--- DEBUG START ---");
  console.log("Request Email:", `"${email}"`);
  
  // Try finding the user first WITHOUT selection to see if the user exists at all
  const user = await User.findOne({ email }).select('+mfaSecret +mfaEnabled refreshTokens');
  
  console.log("User Found in DB:", !!user);
  if (user) {
    console.log("User MFA Enabled status:", user.mfaEnabled);
  }
  console.log("--- DEBUG END ---");

  if (!user || !user.mfaEnabled) {
    return next(new AppError(401, 'MFA is not enabled or user not found'));
  }
  // ... rest of code
  

  // 2. Verify TOTP
  const isValid = speakeasy.totp.verify({
    secret: user.mfaSecret,
    encoding: 'base32',
    token: code.replace(/\s/g, ''),
    window: 4, 
  });

  if (!isValid) {
    return next(new AppError(401, 'Invalid MFA code'));
  }

  // 3. Use YOUR project's sign functions
  const accessToken = signAccessToken(user._id);
  const refreshToken = signRefreshToken(user._id);

  // 4. Hash the refresh token before saving (matching your utils)
  const hashedToken = hashToken(refreshToken);

  // 5. Push to refreshTokens array
  user.refreshTokens.push({
    token: hashedToken, // Save the HASHED version
    family: uuidv4(),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
  });

  await user.save();

  // 6. Return the RAW refreshToken to the user (they store this)
  res.json({
    success: true,
    message: 'Login successful',
    data: {
      accessToken,
      refreshToken, // User gets the unhashed version
      user: {
        id: user._id,
        name: user.name,
        email: user.email
      }
    }
  });
});