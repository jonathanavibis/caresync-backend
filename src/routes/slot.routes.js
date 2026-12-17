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

router.get('/doctor/:doctorId', getDoctorPublicSlots);

router.get('/mine', requireAuth, requireRole('operator'), getMySlots);
router.post('/', requireAuth, requireRole('operator'), createSlot);
router.patch('/:id', requireAuth, requireRole('operator'), updateSlot);
router.delete('/:id', requireAuth, requireRole('operator'), deleteSlot);

export default router;
