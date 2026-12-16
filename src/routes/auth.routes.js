import { Router } from 'express';
import {
  getMe,
  githubAuthCallback,
  githubAuthStart,
  googleLogin,
  login,
  logout,
  register,
} from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/google', googleLogin);
router.get('/github', githubAuthStart);
router.get('/github/callback', githubAuthCallback);
router.post('/logout', logout);
router.get('/me', requireAuth, getMe);

export default router;
