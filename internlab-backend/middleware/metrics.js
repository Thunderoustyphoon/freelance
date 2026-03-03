const { httpRequestDurationMs, httpRequestsTotal } = require('../utils/metrics');

const metricsMiddleware = (req, res, next) => {
  const end = httpRequestDurationMs.startTimer();

  res.on('finish', () => {
    const route = req.route?.path || req.baseUrl || req.path || 'unknown';
    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode),
    };
    end(labels);
    httpRequestsTotal.inc(labels);
  });

  next();
};

module.exports = metricsMiddleware;
