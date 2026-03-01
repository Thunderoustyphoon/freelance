const { verifyAccessToken } = require('../utils/jwt');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const User = require('../models/User');

const authenticate = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('No access token provided', 401));
  }
  const token = authHeader.split(' ')[1];
  const payload = verifyAccessToken(token);

  const user = await User.findById(payload.sub).select('-password -refreshTokens');
  if (!user || !user.isActive) {
    return next(new AppError('User not found or inactive', 401));
  }
  req.user = user;
  next();
});

const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return next(new AppError('Insufficient permissions', 403));
  }
  next();
};

module.exports = { authenticate, authorize };
