import { Router } from 'express';
import { createReview, getDoctorReviews } from '../controllers/review.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requireRole } from '../middlewares/role.middleware.js';

const router = Router();

router.get('/doctor/:doctorId', getDoctorReviews);
router.post('/', requireAuth, requireRole('patient'), createReview);

export default router;
