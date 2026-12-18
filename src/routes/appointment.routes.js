import { Router } from 'express';
import {
  cancelPendingAppointment,
  createAppointment,
  getAppointmentReceipt,
  getBookingPricePreview,
  getMyAppointments,
  getOperatorQueue,
  saveAppointmentPrescription,
  updateAppointmentStatus,
} from '../controllers/appointment.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.use(requireAuth);

// Patient endpoints
router.get('/price-preview', requireRole('patient'), getBookingPricePreview);
router.post('/', requireRole('patient'), createAppointment);
router.get('/mine', requireRole('patient'), getMyAppointments);
router.patch('/:id/cancel', requireRole('patient'), cancelPendingAppointment);

// Operator endpoints
router.get('/queue', requireRole('operator'), getOperatorQueue);
router.patch('/:id/status', requireRole('operator'), updateAppointmentStatus);
router.patch('/:id/prescription', requireRole('operator'), saveAppointmentPrescription);

// Shared verified receipt endpoint (ownership checked inside controller)
router.get('/:id/receipt', getAppointmentReceipt);

export default router;
