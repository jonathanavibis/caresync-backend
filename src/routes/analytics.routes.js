import { Router } from 'express';
import { getOperatorAnalytics } from '../controllers/analytics.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.get('/operator', requireAuth, requireRole('operator'), getOperatorAnalytics);

export default router;
