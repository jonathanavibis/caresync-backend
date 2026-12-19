import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_ORIGINS = [
  'http://localhost:3000',
  'https://caresync-clinics.vercel.app',
  'https://caresync-liveside.vercel.app',
];

const parseClientUrls = () => {
  const raw = process.env.CLIENT_URL || '';
  const fromEnv = raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return Array.from(new Set([...fromEnv, ...DEFAULT_ORIGINS]));
};

export function isAllowedClientOrigin(origin) {
  if (!origin) return true;
  const normalized = origin.replace(/\/+$/, '');
  if (env.clientUrls.includes(normalized)) return true;
  if (/^https:\/\/caresync-(clinics|liveside)(-[a-z0-9-]+)?\.vercel\.app$/i.test(normalized)) {
    return true;
  }
  return false;
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  mongoUri: process.env.MONGODB_URI || '',
  mongoDbName: process.env.MONGODB_DB_NAME || 'caresync',
  clientUrls: parseClientUrls(),
  serverUrl: (process.env.SERVER_URL || 'https://caresync-backend-one.vercel.app').replace(/\/+$/, ''),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  githubClientId: process.env.GITHUB_CLIENT_ID || '',
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET || '',
  githubCallbackUrl: process.env.GITHUB_CALLBACK_URL || '',
  adminName: process.env.ADMIN_NAME || 'CareSync Administrator',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@caresync.health',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@CareSync2026',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
  imgbbApiKey: process.env.IMGBB_API_KEY || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};
