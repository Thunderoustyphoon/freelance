const { AppError } = require('../utils/AppError'); // Ensure {} is here

const errorHandler = (err, req, res, _next) => {
  // Use the original message if it's already an AppError, or map it
  let error = err;

  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'resource';
    error = new AppError(409, `${field} already exists`); // Fixed parameter order (409 first)
  }

  if (err.name === 'CastError') {
    error = new AppError(400, `Invalid ${err.path}: ${err.value}`);
  }

  if (err.name === 'JsonWebTokenError') error = new AppError(401, 'Invalid token');
  if (err.name === 'TokenExpiredError') error = new AppError(401, 'Token expired');

  // FIX: Use statusCode and message from the error object directly
  const statusCode = error.statusCode || 500;
  
  // Use error.message directly so your "Invalid Email" shows up
  const message = error.message || 'Internal Server Error';

  if (req.log) {
    req.log.error({ err, statusCode }, 'request-error');
  }

  res.status(statusCode).json({
    success: false,
    message: message, // <--- This will now show the actual Zod error
    requestId: req.requestId || req.id,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

module.exports = errorHandler;


