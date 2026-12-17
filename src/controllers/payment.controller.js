import { Payment } from '../models/index.js';
import {
  cancelUnpaidBooking,
  retryCheckoutForPendingAppointment,
  verifyStripePayment,
} from '../services/booking.service.js';
import { resolveClientOrigin } from '../services/stripe.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const createCheckoutForAppointment = asyncHandler(async (req, res) => {
  const { appointmentId } = req.params;
  const clientOrigin = resolveClientOrigin(req);

  const result = await retryCheckoutForPendingAppointment({
    appointmentId,
    patientUser: req.user,
    clientOrigin,
  });

  res.status(200).json({
    success: true,
    message: 'Stripe Checkout session created',
    checkoutUrl: result.checkoutUrl,
    sessionId: result.sessionId,
    appointment: result.appointment,
    payment: result.payment,
  });
});

export const verifyCheckoutSession = asyncHandler(async (req, res) => {
  const sessionId = req.body?.sessionId || req.query?.session_id;

  const result = await verifyStripePayment({
    sessionId,
    patientUserId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: result.refundRequired
      ? 'Payment arrived after the slot hold expired and the slot was taken. Marked for refund.'
      : result.alreadyVerified
        ? 'Payment already verified and appointment confirmed'
        : 'Stripe payment verified and appointment confirmed',
    ...result,
  });
});

export const cancelCheckoutBooking = asyncHandler(async (req, res) => {
  const { appointmentId } = req.params;

  const result = await cancelUnpaidBooking({
    appointmentId,
    patientUserId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: 'Checkout cancelled and slot hold released',
    appointment: result.appointment,
    payment: result.payment,
  });
});

export const getMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ patient: req.user._id })
    .populate({
      path: 'appointment',
      select: 'bookingReference mode status symptoms',
      populate: { path: 'slot', select: 'date startTime endTime' },
    })
    .populate({
      path: 'doctor',
      select: 'specialty registrationNumber clinicName',
      populate: { path: 'user', select: 'name' },
    })
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    payments,
  });
});
