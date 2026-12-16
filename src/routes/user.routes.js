import { Router } from 'express';
import {
  submitOperatorApplication,
  updateProfile,
  uploadProfileImage,
} from '../controllers/user.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.use(requireAuth);

router.patch('/profile', updateProfile);
router.post('/upload-image', uploadProfileImage);
router.post('/operator-application', requireRole('operator'), submitOperatorApplication);

export default router;
