const crypto = require('crypto');
const logger = require('../utils/logger');

const requestContext = (req, res, next) => {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  req.requestId = requestId;
  req.log = logger.child({ requestId, method: req.method, path: req.originalUrl });
  res.setHeader('x-request-id', requestId);
  next();
};

module.exports = requestContext;
