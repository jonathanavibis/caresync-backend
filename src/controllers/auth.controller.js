import bcrypt from 'bcryptjs';
import { env, isAllowedClientOrigin } from '../config/env.js';
import { DoctorProfile, User } from '../models/index.js';
import {
  buildGithubAuthorizeUrl,
  clearAuthCookie,
  createGithubOAuthState,
  exchangeGithubCodeForProfile,
  GITHUB_STATE_COOKIE,
  sanitizeUser,
  setAuthCookie,
  signAuthToken,
  validatePasswordStrength,
  verifyGithubOAuthState,
  verifyGoogleCredential,
} from '../services/auth.service.js';
import { syncAndGetMembershipStatus } from '../services/membership.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ALLOWED_SIGNUP_ROLES = ['patient', 'operator'];

function getPrimaryClientOrigin(req) {
  const referer = req?.headers?.referer;
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (isAllowedClientOrigin(refOrigin)) return refOrigin;
    } catch {
      // ignore invalid referer
    }
  }
  const forwardedHost = req?.headers?.['x-forwarded-host'];
  const forwardedProto = req?.headers?.['x-forwarded-proto'] || 'https';
  if (forwardedHost && !forwardedHost.includes('caresync-backend')) {
    const candidate = `${forwardedProto}://${forwardedHost}`;
    if (isAllowedClientOrigin(candidate)) return candidate;
  }
  return env.isProd
    ? 'https://caresync-liveside.vercel.app'
    : (env.clientUrls[0] || 'http://localhost:3000').replace(/\/+$/, '');
}

function getGithubCallbackUrl(req) {
  if (env.githubCallbackUrl && !env.isProd) {
    return env.githubCallbackUrl;
  }
  return `${getPrimaryClientOrigin(req)}/api/auth/github/callback`;
}

function getDashboardRouteByRole(role) {
  if (role === 'admin') return '/dashboard/admin';
  if (role === 'operator') return '/dashboard/operator';
  return '/dashboard/patient';
}

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, role = 'patient', imageUrl = '' } = req.body || {};

  if (!name || !name.trim()) {
    throw new AppError('Full name is required', 400);
  }
  if (!email || !email.trim()) {
    throw new AppError('Email address is required', 400);
  }

  const normalizedRole = String(role).toLowerCase().trim();
  if (!ALLOWED_SIGNUP_ROLES.includes(normalizedRole)) {
    throw new AppError('Registration only allows patient or operator roles', 403);
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    throw new AppError(passwordError, 400);
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError('An account with this email already exists', 409);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    role: normalizedRole,
    authProvider: 'local',
    avatarUrl: typeof imageUrl === 'string' ? imageUrl.trim() : '',
  });

  const token = signAuthToken(user);
  setAuthCookie(res, token);

  res.status(201).json({
    success: true,
    message: 'Account registered successfully',
    user: sanitizeUser(user),
    doctorProfile: null,
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  if (!email || !password) {
    throw new AppError('Email and password are required', 400);
  }

  const user = await User.findOne({ email: email.toLowerCase().trim() }).select(
    '+passwordHash'
  );

  if (!user || !user.passwordHash) {
    throw new AppError('Invalid email or password', 401);
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401);
  }

  if (!user.isActive) {
    throw new AppError('Your account has been suspended. Contact support.', 403);
  }

  const doctorProfile =
    user.role === 'operator'
      ? await DoctorProfile.findOne({ user: user._id }).populate('department', 'name slug')
      : null;

  const token = signAuthToken(user);
  setAuthCookie(res, token);

  res.status(200).json({
    success: true,
    message: 'Logged in successfully',
    user: sanitizeUser(user),
    doctorProfile,
  });
});

export const googleLogin = asyncHandler(async (req, res) => {
  const { credential } = req.body || {};
  const googleProfile = await verifyGoogleCredential(credential);

  let user = await User.findOne({
    $or: [{ googleId: googleProfile.googleId }, { email: googleProfile.email }],
  });

  if (!user) {
    user = await User.create({
      name: googleProfile.name,
      email: googleProfile.email,
      role: 'patient',
      authProvider: 'google',
      googleId: googleProfile.googleId,
      avatarUrl: googleProfile.avatarUrl,
    });
  } else {
    if (!user.isActive) {
      throw new AppError('Your account has been suspended. Contact support.', 403);
    }
    let updated = false;
    if (!user.googleId) {
      user.googleId = googleProfile.googleId;
      updated = true;
    }
    if (!user.avatarUrl && googleProfile.avatarUrl) {
      user.avatarUrl = googleProfile.avatarUrl;
      updated = true;
    }
    if (updated) {
      await user.save();
    }
  }

  const doctorProfile =
    user.role === 'operator'
      ? await DoctorProfile.findOne({ user: user._id }).populate('department', 'name slug')
      : null;

  const token = signAuthToken(user);
  setAuthCookie(res, token);

  res.status(200).json({
    success: true,
    message: 'Signed in with Google successfully',
    user: sanitizeUser(user),
    doctorProfile,
  });
});

export const githubAuthStart = asyncHandler(async (req, res) => {
  const redirectParam = typeof req.query.redirect === 'string' ? req.query.redirect : '';
  const { nonce, stateToken } = createGithubOAuthState(redirectParam);

  res.cookie(GITHUB_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60 * 1000,
  });

  const authorizeUrl = buildGithubAuthorizeUrl(stateToken, getGithubCallbackUrl(req));
  res.redirect(authorizeUrl);
});

export const githubAuthCallback = asyncHandler(async (req, res) => {
  const clientOrigin = getPrimaryClientOrigin(req);
  const { code, state, error } = req.query;

  if (error) {
    return res.redirect(
      `${clientOrigin}/login?error=${encodeURIComponent('GitHub login was cancelled')}`
    );
  }

  try {
    const cookieNonce = req.cookies?.[GITHUB_STATE_COOKIE];
    res.clearCookie(GITHUB_STATE_COOKIE, { path: '/' });

    const redirectPath = verifyGithubOAuthState(state, cookieNonce);
    const ghProfile = await exchangeGithubCodeForProfile(code, getGithubCallbackUrl(req));

    let user = await User.findOne({
      $or: [{ githubId: ghProfile.githubId }, { email: ghProfile.email }],
    });

    if (!user) {
      user = await User.create({
        name: ghProfile.name,
        email: ghProfile.email,
        role: 'patient',
        authProvider: 'github',
        githubId: ghProfile.githubId,
        avatarUrl: ghProfile.avatarUrl,
      });
    } else {
      if (!user.isActive) {
        return res.redirect(
          `${clientOrigin}/login?error=${encodeURIComponent(
            'Your account has been suspended. Contact support.'
          )}`
        );
      }
      let updated = false;
      if (!user.githubId) {
        user.githubId = ghProfile.githubId;
        updated = true;
      }
      if (!user.avatarUrl && ghProfile.avatarUrl) {
        user.avatarUrl = ghProfile.avatarUrl;
        updated = true;
      }
      if (updated) {
        await user.save();
      }
    }

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    const destination = redirectPath || getDashboardRouteByRole(user.role);
    return res.redirect(`${clientOrigin}${destination}`);
  } catch (err) {
    return res.redirect(
      `${clientOrigin}/login?error=${encodeURIComponent(
        err.message || 'GitHub login failed'
      )}`
    );
  }
});

export const logout = asyncHandler(async (_req, res) => {
  clearAuthCookie(res);
  res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
});

export const getMe = asyncHandler(async (req, res) => {
  await syncAndGetMembershipStatus(req.user);

  const doctorProfile =
    req.user.role === 'operator'
      ? await DoctorProfile.findOne({ user: req.user._id }).populate('department', 'name slug')
      : null;

  res.status(200).json({
    success: true,
    user: sanitizeUser(req.user),
    doctorProfile,
  });
});
