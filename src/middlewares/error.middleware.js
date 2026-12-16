import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

export function notFoundHandler(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

export function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let details = err.details || null;

  if (err.name === 'ValidationError') {
    statusCode = 400;
    const fields = Object.values(err.errors || {}).map((e) => e.message);
    message = fields[0] || 'Validation failed';
    details = fields;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path || 'identifier'} format`;
  } else if (err.code === 11000) {
    statusCode = 409;
    const dupFields = Object.keys(err.keyPattern || {});
    message = dupFields.length
      ? `${dupFields.join(', ')} already exists`
      : 'Duplicate resource conflict';
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Invalid or expired authentication token';
  }

  const payload = {
    success: false,
    message,
  };

  if (details) {
    payload.details = details;
  }

  if (!env.isProd && statusCode >= 500) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
}
