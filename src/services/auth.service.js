import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

export const AUTH_COOKIE_NAME = 'caresync_token';
export const GITHUB_STATE_COOKIE = 'caresync_gh_state';

const googleClient = env.googleClientId ? new OAuth2Client(env.googleClientId) : null;

export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 6) {
    return 'Password must be at least 6 characters long';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter';
  }
  return null;
}

export function signAuthToken(user) {
  if (!env.jwtSecret) {
    throw new AppError('JWT_SECRET is not configured on the server', 500);
  }
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      email: user.email,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export function verifyAuthToken(token) {
  if (!env.jwtSecret) {
    throw new AppError('JWT_SECRET is not configured on the server', 500);
  }
  return jwt.verify(token, env.jwtSecret);
}

export function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export function setAuthCookie(res, token) {
  res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
}

export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    path: '/',
  });
}

export async function verifyGoogleCredential(credential) {
  if (!env.googleClientId || !googleClient) {
    throw new AppError('Google Sign-In is not configured on the server', 503);
  }
  if (!credential) {
    throw new AppError('Google credential token is required', 400);
  }

  const ticket = await googleClient.verifyIdToken({
    idToken: credential,
    audience: env.googleClientId,
  });

  const payload = ticket.getPayload();
  if (!payload || !payload.email || !payload.email_verified) {
    throw new AppError('Google account email could not be verified', 401);
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
    avatarUrl: payload.picture || '',
  };
}

export function createGithubOAuthState(redirectPath = '') {
  if (!env.githubClientId || !env.githubClientSecret) {
    throw new AppError('GitHub login is not configured on the server', 503);
  }
  const nonce = crypto.randomBytes(16).toString('hex');
  const safeRedirect =
    typeof redirectPath === 'string' &&
    redirectPath.startsWith('/') &&
    !redirectPath.startsWith('//')
      ? redirectPath
      : '';

  const stateToken = jwt.sign({ nonce, redirect: safeRedirect }, env.jwtSecret, {
    expiresIn: '10m',
  });

  return { nonce, stateToken };
}

export function buildGithubAuthorizeUrl(stateToken, callbackUrl) {
  const params = new URLSearchParams({
    client_id: env.githubClientId,
    redirect_uri: callbackUrl,
    scope: 'read:user user:email',
    state: stateToken,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export function verifyGithubOAuthState(stateToken, cookieNonce) {
  if (!stateToken || !cookieNonce) {
    throw new AppError('Invalid GitHub OAuth state', 401);
  }
  const decoded = jwt.verify(stateToken, env.jwtSecret);
  if (!decoded?.nonce || decoded.nonce !== cookieNonce) {
    throw new AppError('GitHub OAuth state mismatch', 401);
  }
  return decoded.redirect || '';
}

export async function exchangeGithubCodeForProfile(code, callbackUrl) {
  if (!env.githubClientId || !env.githubClientSecret) {
    throw new AppError('GitHub login is not configured on the server', 503);
  }
  if (!code) {
    throw new AppError('GitHub authorization code is missing', 400);
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: env.githubClientId,
      client_secret: env.githubClientSecret,
      code,
      redirect_uri: callbackUrl,
    }),
  });

  const tokenData = await tokenRes.json().catch(() => null);
  if (!tokenRes.ok || !tokenData?.access_token) {
    throw new AppError(
      tokenData?.error_description || 'Failed to exchange GitHub authorization code',
      401
    );
  }

  const ghHeaders = {
    Authorization: `Bearer ${tokenData.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CareSync-Auth',
  };

  const [userRes, emailsRes] = await Promise.all([
    fetch('https://api.github.com/user', { headers: ghHeaders }),
    fetch('https://api.github.com/user/emails', { headers: ghHeaders }),
  ]);

  const ghUser = await userRes.json().catch(() => null);
  if (!userRes.ok || !ghUser?.id) {
    throw new AppError('Could not retrieve GitHub user profile', 401);
  }

  const ghEmails = emailsRes.ok ? await emailsRes.json().catch(() => []) : [];
  const primaryVerified = Array.isArray(ghEmails)
    ? ghEmails.find((e) => e.primary && e.verified) ||
      ghEmails.find((e) => e.verified)
    : null;

  const email = (primaryVerified?.email || ghUser.email || '').toLowerCase();
  if (!email) {
    throw new AppError(
      'No verified email address was found on your GitHub account',
      400
    );
  }

  return {
    githubId: String(ghUser.id),
    email,
    name: ghUser.name || ghUser.login || email.split('@')[0],
    avatarUrl: ghUser.avatar_url || '',
  };
}

export function sanitizeUser(userDoc) {
  if (!userDoc) return null;
  const obj = typeof userDoc.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
  delete obj.passwordHash;
  return obj;
}
