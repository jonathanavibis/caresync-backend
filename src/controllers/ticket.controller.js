import crypto from 'crypto';
import { Ticket } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ALLOWED_CATEGORIES = ['Booking', 'Payment', 'Technical', 'Feedback', 'Other'];

export const createTicket = asyncHandler(async (req, res) => {
  const { name, email, phone = '', subject, category = 'Other', message } = req.body || {};

  if (!name?.trim() || !email?.trim() || !subject?.trim() || !message?.trim()) {
    throw new AppError('Name, email, subject, and message are required', 400);
  }

  const normalizedCategory = ALLOWED_CATEGORIES.includes(category) ? category : 'Other';
  const ticketRef = `CS-TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const ticket = await Ticket.create({
    ticketRef,
    user: req.user ? req.user._id : null,
    name: name.trim(),
    email: email.toLowerCase().trim(),
    phone: String(phone || '').trim(),
    subject: subject.trim(),
    category: normalizedCategory,
    message: message.trim(),
    status: 'Open',
  });

  res.status(201).json({
    success: true,
    message: `Support ticket ${ticket.ticketRef} submitted successfully`,
    ticket,
  });
});

export const getMyTickets = asyncHandler(async (req, res) => {
  const tickets = await Ticket.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    tickets,
  });
});
