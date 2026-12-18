import { Router } from 'express';
import {
  getMyWishlist,
  submitOperatorApplication,
  toggleWishlistDoctor,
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

router.get('/wishlist', requireRole('patient'), getMyWishlist);
router.post('/wishlist/:doctorId', requireRole('patient'), toggleWishlistDoctor);

export default router;
