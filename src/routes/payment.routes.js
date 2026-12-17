import { Router } from 'express';
import {
  cancelCheckoutBooking,
  createCheckoutForAppointment,
  getMyPayments,
  verifyCheckoutSession,
} from '../controllers/payment.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.use(requireAuth, requireRole('patient'));

router.get('/mine', getMyPayments);
router.post('/checkout/:appointmentId', createCheckoutForAppointment);
router.post('/verify-session', verifyCheckoutSession);
router.post('/cancel/:appointmentId', cancelCheckoutBooking);

export default router;
