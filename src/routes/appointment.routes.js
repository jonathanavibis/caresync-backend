import { Router } from 'express';
import {
  cancelPendingAppointment,
  createAppointment,
  getMyAppointments,
} from '../controllers/appointment.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.use(requireAuth);

router.post('/', requireRole('patient'), createAppointment);
router.get('/mine', requireRole('patient'), getMyAppointments);
router.patch('/:id/cancel', requireRole('patient'), cancelPendingAppointment);

export default router;
