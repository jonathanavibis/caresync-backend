import { Router } from 'express';
import {
  createAdminDepartment,
  getAdminOverview,
  listAdminAiLogs,
  listAdminBookings,
  listAdminDepartments,
  listAdminDoctors,
  listAdminPayments,
  listAdminTickets,
  listAdminUsers,
  markPaymentRefunded,
  updateAdminDepartment,
  updateAdminTicketStatus,
  updateDoctorStatus,
  updateUserRoleOrStatus,
  verifyDoctorProfile,
} from '../controllers/admin.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.use(requireAuth, requireRole('admin'));

router.get('/overview', getAdminOverview);

router.get('/doctors', listAdminDoctors);
router.patch('/doctors/:id/verify', verifyDoctorProfile);
router.patch('/doctors/:id/status', updateDoctorStatus);

router.get('/users', listAdminUsers);
router.patch('/users/:id/role', updateUserRoleOrStatus);

router.get('/departments', listAdminDepartments);
router.post('/departments', createAdminDepartment);
router.patch('/departments/:id', updateAdminDepartment);

router.get('/bookings', listAdminBookings);
router.get('/payments', listAdminPayments);
router.patch('/payments/:id/refund', markPaymentRefunded);

router.get('/tickets', listAdminTickets);
router.patch('/tickets/:id', updateAdminTicketStatus);

router.get('/ai-logs', listAdminAiLogs);

export default router;
