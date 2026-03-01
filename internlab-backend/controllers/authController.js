const crypto = require('crypto');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken, parseExpiry } = require('../utils/jwt');

// ─── Helpers ──────────────────────────────────────────────────────────────────
const GRACE_PERIOD_MS = 30 * 1000; // 30 seconds

const setRefreshCookie = (res, token) => {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d'),
  });
};

// ─── Register ─────────────────────────────────────────────────────────────────
exports.register = asyncHandler(async (req, res, next) => {
  const { name, email, password, role } = req.body;

  const existing = await User.findOne({ email });
  if (existing) return next(new AppError('Email already registered', 409));

  const user = await User.create({ name, email, password, role });

  const accessToken = signAccessToken(user._id, user.role);
  const family = crypto.randomUUID();
  const refreshToken = signRefreshToken(user._id, family);

  const expiryMs = parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d');
  user.refreshTokens.push({
    token: hashToken(refreshToken),
    family,
    expiresAt: new Date(Date.now() + expiryMs),
  });
  await user.save();

  setRefreshCookie(res, refreshToken);

  res.status(201).json({
    success: true,
    data: { accessToken, user: { id: user._id, name: user.name, email: user.email, role: user.role } },
  });
});

// ─── Login ────────────────────────────────────────────────────────────────────
exports.login = asyncHandler(async (req, res, next) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+password');
  if (!user || !user.isActive) return next(new AppError('Invalid credentials', 401));

  const isMatch = await user.comparePassword(password, user.password);
  if (!isMatch) return next(new AppError('Invalid credentials', 401));

  const accessToken = signAccessToken(user._id, user.role);
  const family = crypto.randomUUID();
  const refreshToken = signRefreshToken(user._id, family);

  const expiryMs = parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d');
  user.refreshTokens.push({
    token: hashToken(refreshToken),
    family,
    expiresAt: new Date(Date.now() + expiryMs),
  });
  await user.save();

  setRefreshCookie(res, refreshToken);

  res.json({
    success: true,
    data: { accessToken, user: { id: user._id, name: user.name, email: user.email, role: user.role } },
  });
});

// ─── Refresh Token — FIX: Grace Period + Rotation Security ───────────────────
// RACE CONDITION FIX:
//   If two concurrent requests hit /refresh with the same token:
//   - First request: finds token valid → rotates → old token gets 30s grace period
//   - Second request: finds token in grace period → issues SAME new access token
//   This prevents user lockout without compromising security.
//
// REUSE DETECTION:
//   If a token is used after its grace period has expired AND it's already rotated,
//   it means a theft has occurred. The entire token family is revoked.
exports.refresh = asyncHandler(async (req, res, next) => {
  const incomingToken = req.cookies?.refreshToken;
  if (!incomingToken) return next(new AppError('No refresh token provided', 401));

  let payload;
  try {
    payload = verifyRefreshToken(incomingToken);
  } catch {
    return next(new AppError('Invalid refresh token', 401));
  }

  const { sub: userId, family } = payload;
  const hashedIncoming = hashToken(incomingToken);

  const user = await User.findById(userId).select('+refreshTokens');
  if (!user || !user.isActive) return next(new AppError('User not found', 401));

  const tokenRecord = user.refreshTokens.find(t => t.token === hashedIncoming && t.family === family);

  if (!tokenRecord) {
    // Token not found in this family — could be a reuse attack
    // Revoke the entire family
    user.refreshTokens = user.refreshTokens.filter(t => t.family !== family);
    await user.save();
    return next(new AppError('Refresh token reuse detected. All sessions invalidated.', 401));
  }

  if (tokenRecord.revoked) {
    // Check grace period for concurrent request tolerance
    if (tokenRecord.gracePeriodUntil && tokenRecord.gracePeriodUntil > new Date()) {
      // Within grace period — find the newest non-revoked token in this family
      const newRecord = user.refreshTokens.find(t => t.family === family && !t.revoked);
      if (!newRecord) return next(new AppError('Session expired', 401));

      // Re-issue access token only (refresh stays the same during grace period)
      const accessToken = signAccessToken(user._id, user.role);
      return res.json({ success: true, data: { accessToken } });
    }
    // Grace period expired — treat as token theft
    user.refreshTokens = user.refreshTokens.filter(t => t.family !== family);
    await user.save();
    return next(new AppError('Refresh token already used. Session terminated.', 401));
  }

  // Valid token — rotate it
  const now = new Date();
  tokenRecord.revoked = true;
  tokenRecord.gracePeriodUntil = new Date(now.getTime() + GRACE_PERIOD_MS);

  const newFamily = family; // keep same family for lineage tracking
  const newRefreshToken = signRefreshToken(user._id, newFamily);
  const expiryMs = parseExpiry(process.env.JWT_REFRESH_EXPIRES || '7d');

  user.refreshTokens.push({
    token: hashToken(newRefreshToken),
    family: newFamily,
    expiresAt: new Date(Date.now() + expiryMs),
  });
  await user.save();

  const accessToken = signAccessToken(user._id, user.role);
  setRefreshCookie(res, newRefreshToken);

  res.json({ success: true, data: { accessToken } });
});

// ─── Logout ───────────────────────────────────────────────────────────────────
exports.logout = asyncHandler(async (req, res) => {
  const incomingToken = req.cookies?.refreshToken;

  if (incomingToken && req.user) {
    const hashed = hashToken(incomingToken);
    const user = await User.findById(req.user._id).select('+refreshTokens');
    if (user) {
      user.refreshTokens = user.refreshTokens.filter(t => t.token !== hashed);
      await user.save();
    }
  }

  res.clearCookie('refreshToken');
  res.json({ success: true, message: 'Logged out successfully' });
});

// ─── Logout All Devices ───────────────────────────────────────────────────────
exports.logoutAll = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+refreshTokens');
  user.refreshTokens = [];
  await user.save();
  res.clearCookie('refreshToken');
  res.json({ success: true, message: 'Logged out from all devices' });
});
