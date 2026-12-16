import { Router } from 'express';
import { createTicket, getMyTickets } from '../controllers/ticket.controller.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';

const router = Router();

router.post('/', optionalAuth, createTicket);
router.get('/mine', requireAuth, getMyTickets);

export default router;
