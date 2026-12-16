import { Router } from 'express';
import {
  getDoctorDetails,
  getFeaturedDoctors,
  listDoctors,
} from '../controllers/doctor.controller.js';

const router = Router();

router.get('/featured', getFeaturedDoctors);
router.get('/', listDoctors);
router.get('/:id', getDoctorDetails);

export default router;
