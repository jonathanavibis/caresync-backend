import { Router } from 'express';
import {
  cancelSubscription,
  getMySubscription,
  listPlans,
  startSubscriptionCheckout,
  verifySubscriptionPayment,
} from '../controllers/subscription.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

const router = Router();

router.get('/plans', listPlans);
router.get('/me', requireAuth, getMySubscription);
router.post('/checkout', requireAuth, startSubscriptionCheckout);
router.post('/verify', requireAuth, verifySubscriptionPayment);
router.post('/cancel', requireAuth, cancelSubscription);

export default router;
