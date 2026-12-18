import { Router } from 'express';
import {
  createSlot,
  deleteSlot,
  getDoctorPublicSlots,
  getMySlots,
  updateSlot,
} from '../controllers/slot.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

// All /api/slots endpoints require JWT authentication
router.use(requireAuth);

router.get('/doctor/:doctorId', getDoctorPublicSlots);

router.get('/mine', requireRole('operator'), getMySlots);
router.post('/', requireRole('operator'), createSlot);
router.patch('/:id', requireRole('operator'), updateSlot);
router.delete('/:id', requireRole('operator'), deleteSlot);

export default router;
