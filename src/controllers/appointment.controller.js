import { Appointment, Payment } from '../models/index.js';
import {
  cancelUnpaidBooking,
  createBookingAndCheckout,
} from '../services/booking.service.js';
import { resolveClientOrigin } from '../services/stripe.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const createAppointment = asyncHandler(async (req, res) => {
  const { slotId, symptoms } = req.body || {};
  const clientOrigin = resolveClientOrigin(req);

  const result = await createBookingAndCheckout({
    patientUser: req.user,
    slotId,
    symptoms,
    clientOrigin,
  });

  res.status(201).json({
    success: true,
    message: 'Slot held for 15 minutes. Redirecting to Stripe Checkout...',
    appointment: result.appointment,
    payment: result.payment,
    checkoutUrl: result.checkoutUrl,
    sessionId: result.sessionId,
  });
});

export const getMyAppointments = asyncHandler(async (req, res) => {
  const appointments = await Appointment.find({ patient: req.user._id })
    .populate({
      path: 'doctor',
      select: 'specialty qualifications registrationNumber clinicName location badge',
      populate: { path: 'user', select: 'name avatarUrl' },
    })
    .populate('department', 'name slug')
    .populate('slot', 'date startTime endTime mode fee')
    .sort({ createdAt: -1 })
    .lean();

  const appointmentIds = appointments.map((a) => a._id);
  const payments = await Payment.find({ appointment: { $in: appointmentIds } }).lean();
  const paymentMap = new Map(payments.map((p) => [p.appointment.toString(), p]));

  const data = appointments.map((appt) => ({
    ...appt,
    payment: paymentMap.get(appt._id.toString()) || null,
  }));

  res.status(200).json({
    success: true,
    appointments: data,
  });
});

export const cancelPendingAppointment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const result = await cancelUnpaidBooking({
    appointmentId: id,
    patientUserId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: 'Pending appointment cancelled and slot hold released',
    appointment: result.appointment,
    payment: result.payment,
  });
});
