const AppError = require('../utils/AppError');

// Zod validation middleware factory
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const message = result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ');
    return next(new AppError(`Validation Error: ${message}`, 400));
  }
  req.body = result.data; // use parsed/coerced data
  next();
};

module.exports = validate;
