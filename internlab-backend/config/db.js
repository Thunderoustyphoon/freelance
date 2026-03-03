const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

const formatDbError = (err) => {
  const raw = err?.message || 'Unknown database connection error';

  if (err?.name === 'MongooseServerSelectionError') {
    if (raw.includes('ECONNREFUSED')) {
      return {
        code: 'DB_CONN_REFUSED',
        message: `MongoDB is not reachable at ${env.MONGO_URI}. Start MongoDB locally or update MONGO_URI in .env.`,
      };
    }
    if (raw.includes('ENOTFOUND')) {
      return {
        code: 'DB_DNS_ERROR',
        message: `MongoDB host could not be resolved for MONGO_URI=${env.MONGO_URI}. Check host/network configuration.`,
      };
    }
    return {
      code: 'DB_SELECTION_ERROR',
      message: `Could not select a MongoDB server for MONGO_URI=${env.MONGO_URI}.`,
    };
  }

  return {
    code: 'DB_CONNECT_ERROR',
    message: `MongoDB connection failed: ${raw}`,
  };
};

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    logger.info({ host: conn.connection.host }, 'mongo-connected');
  } catch (err) {
    const formatted = formatDbError(err);
    const startupError = new Error(formatted.message);
    startupError.code = formatted.code;
    startupError.cause = err;
    throw startupError;
  }
};

module.exports = connectDB;
