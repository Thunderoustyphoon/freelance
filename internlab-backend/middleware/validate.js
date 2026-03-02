const { AppError } = require('../utils/AppError'); // Added curly braces


const formatIssues = (issues) => issues.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');

const validate = (schemaOrObject) => (req, res, next) => {
  const schemaObject = schemaOrObject && schemaOrObject.body ? schemaOrObject : { body: schemaOrObject };

  for (const key of ['params', 'query', 'body']) {
    if (!schemaObject[key]) continue;
    const result = schemaObject[key].safeParse(req[key]);
    if (!result.success) {
      return next(new AppError(400, `Validation Error: ${formatIssues(result.error.errors)}`));

    }
    req[key] = result.data;
  }

  return next();
};

module.exports = validate;
