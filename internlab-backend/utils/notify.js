const logger = require('./logger');

const notifyEmail = async ({ to, subject, body }) => {
  // Placeholder transport for local/dev environments.
  // Replace with SES/SendGrid/Mailgun provider in production.
  logger.info({ to, subject, body }, 'email-dispatch');
};

module.exports = { notifyEmail };
