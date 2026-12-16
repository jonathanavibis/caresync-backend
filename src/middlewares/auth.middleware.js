import { User } from '../models/index.js';
import { AUTH_COOKIE_NAME, verifyAuthToken } from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function extractToken(req) {
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
    return req.cookies[AUTH_COOKIE_NAME];
  }
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new AppError('Authentication required. Please log in.', 401);
  }

  const decoded = verifyAuthToken(token);
  const user = await User.findById(decoded.sub);

  if (!user) {
    throw new AppError('Authenticated account no longer exists.', 401);
  }

  if (!user.isActive) {
    throw new AppError('Your account has been suspended. Contact support.', 403);
  }

  req.user = user;
  next();
});

export const optionalAuth = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = verifyAuthToken(token);
    const user = await User.findById(decoded.sub);
    req.user = user && user.isActive ? user : null;
  } catch {
    req.user = null;
  }
  next();
});
