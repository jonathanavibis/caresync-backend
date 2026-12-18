import { Router } from 'express';
import {
  cancelMembership,
  getMyMembership,
  listMembershipPlans,
  startMembershipCheckout,
  verifyMembershipPayment,
} from '../controllers/membership.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.get('/plans', listMembershipPlans);
router.get('/me', requireAuth, getMyMembership);
router.post('/checkout', requireAuth, requireRole('patient'), startMembershipCheckout);
router.post('/verify', requireAuth, requireRole('patient'), verifyMembershipPayment);
router.post('/cancel', requireAuth, requireRole('patient'), cancelMembership);

export default router;
