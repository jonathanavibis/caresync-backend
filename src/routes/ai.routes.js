import { Router } from 'express';
import { chatWithAssistant, triageSymptoms } from '../controllers/ai.controller.js';
import { optionalAuth } from '../middlewares/auth.middleware.js';
import { createRateLimiter } from '../middlewares/rateLimit.middleware.js';

const router = Router();

const triageRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'AI triage rate limit reached (10 requests per 15 minutes). Please try again shortly.',
});

const chatRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'AI chat rate limit reached (25 messages per 15 minutes). Please try again shortly.',
});

router.post('/triage', optionalAuth, triageRateLimiter, triageSymptoms);
router.post('/chat', optionalAuth, chatRateLimiter, chatWithAssistant);

export default router;
