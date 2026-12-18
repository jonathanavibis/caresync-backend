import { Router } from 'express';
import { triageSymptoms } from '../controllers/ai.controller.js';
import { optionalAuth } from '../middlewares/auth.middleware.js';
import { createRateLimiter } from '../middlewares/rateLimit.middleware.js';

const router = Router();

const aiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'AI triage rate limit reached (10 requests per 15 minutes). Please try again shortly.',
});

router.post('/triage', optionalAuth, aiRateLimiter, triageSymptoms);

export default router;
