import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import apiRoutes from './routes/index.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { AppError } from './utils/AppError.js';

const app = express();

app.set('trust proxy', 1);

const corsOptions = {
  origin(origin, callback) {
    // Allow same-origin/server-to-server requests (e.g., Next.js rewrites, Stripe callbacks, curl)
    if (!origin) {
      return callback(null, true);
    }
    if (env.clientUrls.includes(origin)) {
      return callback(null, true);
    }
    return callback(new AppError(`Origin ${origin} is not allowed by CORS`, 403));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true, limit: '8mb' }));

// Ensure cached MongoDB connection is active before handling API requests
app.use('/api', async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

app.get('/', (_req, res) => {
  res.json({
    success: true,
    name: 'CareSync API',
    health: '/api/health',
  });
});

app.use('/api', apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
