/**
 * Custom Error class for API responses
 */
class AppError extends Error {
  constructor(
    statusCode,
    message = "Something went wrong",
    errors = [],        
    stack = ""
  ) {
    super(message);

    this.statusCode = statusCode;
    this.data = null;
    this.message = message;
    this.success = false;
    this.errors = errors;

    // Preserve original stack trace if provided, otherwise capture a new one.
    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

// CommonJS export
module.exports = { AppError };

