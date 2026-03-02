const crypto = require('crypto');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const User = require('../models/User');
const { AppError } = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const logger = require('../utils/logger');
const { notifyEmail } = require('../utils/notify');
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

exports.setupMfa = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+mfaSecret mfaEnabled');
  const secret = speakeasy.generateSecret({
    name: `Internlab (${user.email})`,
    issuer: 'Internlab',
  });

  user.mfaSecret = secret.base32;
  user.mfaEnabled = false;
  await user.save();

  const qrCodeDataUrl = await qrcode.toDataURL(secret.otpauth_url);

  res.json({
    success: true,
    data: {
      secret: process.env.NODE_ENV === 'production' ? undefined : secret.base32,
      otpauthUrl: secret.otpauth_url,
      qrCodeDataUrl,
    },
  });
});

exports.enableMfa = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user._id).select('+mfaSecret mfaEnabled');
  if (!user?.mfaSecret) return next(new AppError(400,'MFA setup is required first'));

  const isValid = speakeasy.totp.verify({
    secret: user.mfaSecret,
    encoding: 'base32',
    token: req.body.token,
    window: 1,
  });

  if (!isValid) return next(new AppError(400,'Invalid MFA token'));

  user.mfaEnabled = true;
  await user.save();

  res.json({ success: true, message: 'MFA enabled successfully' });
});

exports.disableMfa = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user._id).select('+mfaSecret mfaEnabled');
  if (!user?.mfaEnabled) return next(new AppError(400,'MFA is not enabled'));

  const isValid = speakeasy.totp.verify({
    secret: user.mfaSecret,
    encoding: 'base32',
    token: req.body.token,
    window: 1,
  });

  if (!isValid) return next(new AppError(400,'Invalid MFA token'));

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
