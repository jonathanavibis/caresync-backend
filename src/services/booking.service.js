import crypto from 'crypto';
import mongoose from 'mongoose';
import { Appointment, DoctorProfile, Payment, Slot } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { getDhakaDateString } from '../utils/time.js';
import {
  createStripeCheckoutSession,
  retrieveStripeSession,
} from './stripe.service.js';
import { calculateServerConsultationPrice } from './membership.service.js';

export const HOLD_MINUTES = 15;

function generateBookingReference() {
  const datePart = getDhakaDateString().replace(/-/g, '');
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CS-${datePart}-${randPart}`;
}

/**
 * Releases expired holds on a slot and marks stale Pending appointments as Expired.
 */
export async function expireStaleHoldsForSlot(slotId) {
  const now = new Date();
  await Slot.updateMany(
    {
      _id: slotId,
      status: 'Held',
      holdExpiresAt: { $lte: now },
    },
    {
      $set: {
        status: 'Available',
        heldBy: null,
        holdExpiresAt: null,
        bookedAppointment: null,
      },
    }
  );

  const staleAppointments = await Appointment.find({
    slot: slotId,
    status: 'Pending',
    holdExpiresAt: { $lte: now },
  }).select('_id');

  if (staleAppointments.length > 0) {
    const staleIds = staleAppointments.map((a) => a._id);
    await Appointment.updateMany(
      { _id: { $in: staleIds } },
      { $set: { status: 'Expired' } }
    );
    await Payment.updateMany(
      { appointment: { $in: staleIds }, status: 'Unpaid' },
      { $set: { status: 'Cancelled' } }
    );
  }
}

/**
 * Atomically locks a slot for 15 minutes, creates Pending Appointment + Unpaid Payment,
 * and initializes a Stripe Hosted Checkout Session.
 */
export async function createBookingAndCheckout({
  patientUser,
  slotId,
  symptoms,
  clientOrigin,
}) {
  if (!mongoose.Types.ObjectId.isValid(slotId)) {
    throw new AppError('Invalid slot ID format', 400);
  }
  if (!symptoms || !String(symptoms).trim()) {
    throw new AppError('Please describe your symptoms before booking', 400);
  }

  await expireStaleHoldsForSlot(slotId);

  // Reject if a Confirmed / In-Progress / Completed booking already exists for this slot
  const existingConfirmed = await Appointment.findOne({
    slot: slotId,
    status: { $in: ['Confirmed', 'In-Progress', 'Completed'] },
  }).select('_id');

  if (existingConfirmed) {
    throw new AppError('This consultation slot already has a confirmed booking', 409);
  }

  const now = new Date();
  const holdExpiresAt = new Date(now.getTime() + HOLD_MINUTES * 60 * 1000);

  // Atomic 15-minute slot hold
  const heldSlot = await Slot.findOneAndUpdate(
    {
      _id: slotId,
      startDateTimeUtc: { $gt: now },
      $or: [
        { status: 'Available' },
        { status: 'Held', holdExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        status: 'Held',
        heldBy: patientUser._id,
        holdExpiresAt,
      },
    },
    { new: true }
  );

  if (!heldSlot) {
    const existingSlot = await Slot.findById(slotId).lean();
    if (!existingSlot) {
      throw new AppError('Consultation slot not found', 404);
    }
    if (new Date(existingSlot.startDateTimeUtc) <= now) {
      throw new AppError('Cannot book a consultation slot in the past', 400);
    }
    throw new AppError(
      'This slot is currently held or already booked by another patient',
      409
    );
  }

  const doctorProfile = await DoctorProfile.findOne({
    _id: heldSlot.doctor,
    verificationStatus: 'Verified',
  }).populate('user', 'name');

  if (!doctorProfile) {
    await Slot.updateOne(
      { _id: heldSlot._id, heldBy: patientUser._id },
      { $set: { status: 'Available', heldBy: null, holdExpiresAt: null } }
    );
    throw new AppError('This specialist is currently unavailable for booking', 400);
  }

  const pricing = await calculateServerConsultationPrice(heldSlot.fee, patientUser);

  const bookingReference = generateBookingReference();
  const initialTxnId = `CS-PEND-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  let appointment;
  let payment;

  try {
    appointment = await Appointment.create({
      bookingReference,
      patient: patientUser._id,
      doctor: doctorProfile._id,
      slot: heldSlot._id,
      department: doctorProfile.department,
      mode: heldSlot.mode,
      originalFee: pricing.originalFee,
      discountPercent: pricing.discountPercent,
      discountAmount: pricing.discountAmount,
      membershipPlanSnapshot: pricing.membershipPlanName,
      feeSnapshot: pricing.finalFee,
      symptoms: String(symptoms).trim(),
      patientHistorySnapshot: patientUser.medicalHistory || '',
      status: 'Pending',
      holdExpiresAt,
    });

    payment = await Payment.create({
      appointment: appointment._id,
      patient: patientUser._id,
      doctor: doctorProfile._id,
      transactionId: initialTxnId,
      amount: pricing.finalFee,
      currency: 'BDT',
      status: 'Unpaid',
      gatewayMethod: 'Stripe',
    });

    heldSlot.bookedAppointment = appointment._id;
    await heldSlot.save();

    const session = await createStripeCheckoutSession({
      appointment,
      payment,
      doctorName: doctorProfile.user?.name || 'Verified Specialist',
      slot: heldSlot,
      patientEmail: patientUser.email,
      clientOrigin,
    });

    payment.stripeSessionId = session.id;
    await payment.save();

    return {
      appointment,
      payment,
      checkoutUrl: session.url,
      sessionId: session.id,
    };
  } catch (err) {
    // Roll back hold & pending docs if Stripe session creation fails
    await Slot.updateOne(
      { _id: heldSlot._id, heldBy: patientUser._id, status: 'Held' },
      {
        $set: {
          status: 'Available',
          heldBy: null,
          holdExpiresAt: null,
          bookedAppointment: null,
        },
      }
    );
    if (payment?._id) {
      await Payment.deleteOne({ _id: payment._id });
    }
    if (appointment?._id) {
      await Appointment.deleteOne({ _id: appointment._id });
    }
    throw err;
  }
}

/**
 * Initiates a Stripe Checkout Session for an existing Pending & Unpaid appointment
 * belonging to the logged-in patient (blocks double payments).
 */
export async function retryCheckoutForPendingAppointment({
  appointmentId,
  patientUser,
  clientOrigin,
}) {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new AppError('Invalid appointment ID format', 400);
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new AppError('Appointment not found', 404);
  }

  if (!appointment.patient.equals(patientUser._id)) {
    throw new AppError('You do not have permission to pay for this appointment', 403);
  }

  const payment = await Payment.findOne({ appointment: appointment._id });
  if (!payment) {
    throw new AppError('Payment record not found for this appointment', 404);
  }

  if (
    payment.status === 'Paid' ||
    ['Confirmed', 'In-Progress', 'Completed'].includes(appointment.status)
  ) {
    throw new AppError('This appointment has already been paid and confirmed', 409);
  }

  if (appointment.status !== 'Pending') {
    throw new AppError(
      `Cannot pay for an appointment with status ${appointment.status}`,
      409
    );
  }

  const now = new Date();
  if (appointment.holdExpiresAt && appointment.holdExpiresAt <= now) {
    await expireStaleHoldsForSlot(appointment.slot);
    throw new AppError(
      'Your 15-minute slot hold has expired. Please select an open slot and book again.',
      409
    );
  }

  const [slot, doctorProfile] = await Promise.all([
    Slot.findById(appointment.slot).lean(),
    DoctorProfile.findById(appointment.doctor).populate('user', 'name').lean(),
  ]);

  if (!slot || !doctorProfile) {
    throw new AppError('Slot or specialist details are no longer available', 404);
  }

  // Always recompute fee & active membership discount on the server from DB
  const pricing = await calculateServerConsultationPrice(slot.fee, patientUser);
  appointment.originalFee = pricing.originalFee;
  appointment.discountPercent = pricing.discountPercent;
  appointment.discountAmount = pricing.discountAmount;
  appointment.membershipPlanSnapshot = pricing.membershipPlanName;
  appointment.feeSnapshot = pricing.finalFee;
  payment.amount = pricing.finalFee;
  await appointment.save();

  const session = await createStripeCheckoutSession({
    appointment,
    payment,
    doctorName: doctorProfile.user?.name || 'Verified Specialist',
    slot,
    patientEmail: patientUser.email,
    clientOrigin,
  });

  payment.stripeSessionId = session.id;
  payment.status = 'Unpaid';
  await payment.save();

  return {
    checkoutUrl: session.url,
    sessionId: session.id,
    appointment,
    payment,
  };
}

/**
 * Verifies payment status directly with Stripe before marking an appointment Paid & Confirmed.
 * Idempotent and guards against late payments on already-taken slots.
 */
export async function verifyStripePayment({ sessionId, patientUserId }) {
  const session = await retrieveStripeSession(sessionId);

  const metaAppointmentId = session.metadata?.appointmentId;
  let payment = await Payment.findOne({ stripeSessionId: session.id });
  if (!payment && metaAppointmentId && mongoose.Types.ObjectId.isValid(metaAppointmentId)) {
    payment = await Payment.findOne({ appointment: metaAppointmentId });
  }

  if (!payment) {
    throw new AppError('Matching CareSync payment record was not found', 404);
  }

  const appointment = await Appointment.findById(payment.appointment);
  if (!appointment) {
    throw new AppError('Matching CareSync appointment was not found', 404);
  }

  if (!appointment.patient.equals(patientUserId)) {
    throw new AppError('You do not have permission to verify this payment', 403);
  }

  // Idempotent return if already confirmed & paid
  if (payment.status === 'Paid' && appointment.status === 'Confirmed') {
    const populated = await Appointment.findById(appointment._id)
      .populate({
        path: 'doctor',
        populate: { path: 'user', select: 'name avatarUrl' },
      })
      .populate('department', 'name')
      .populate('slot', 'date startTime endTime mode fee')
      .lean();

    return {
      alreadyVerified: true,
      refundRequired: false,
      appointment: populated,
      payment,
    };
  }

  if (session.payment_status !== 'paid') {
    throw new AppError(
      `Stripe payment status is "${session.payment_status}", not paid.`,
      400
    );
  }

  const expectedAmount = Math.round(Number(payment.amount) * 100);
  if (
    Number(session.amount_total) !== expectedAmount ||
    String(session.currency || '').toLowerCase() !== payment.currency.toLowerCase()
  ) {
    throw new AppError('Stripe payment amount or currency mismatch', 400);
  }

  const paymentIntentId =
    typeof session.payment_intent === 'object'
      ? session.payment_intent?.id || ''
      : session.payment_intent || '';

  // Ensure slot is not already booked by another patient (late payment after hold expiry)
  const lockedSlot = await Slot.findOneAndUpdate(
    {
      _id: appointment.slot,
      $or: [
        { status: 'Held', heldBy: patientUserId },
        { status: 'Available' },
        { status: 'Booked', bookedAppointment: appointment._id },
      ],
    },
    {
      $set: {
        status: 'Booked',
        heldBy: null,
        holdExpiresAt: null,
        bookedAppointment: appointment._id,
      },
    },
    { new: true }
  );

  if (!lockedSlot) {
    // Late payment arrived after slot was taken by someone else -> flag for refund
    payment.status = 'RefundRequired';
    payment.refundFlaggedAt = new Date();
    payment.stripeSessionId = session.id;
    payment.paymentIntentId = paymentIntentId;
    payment.transactionId = paymentIntentId || session.id;
    payment.rawGatewayPayload = {
      id: session.id,
      payment_status: session.payment_status,
      amount_total: session.amount_total,
      currency: session.currency,
    };
    await payment.save();

    appointment.status = 'Expired';
    await appointment.save();

    return {
      alreadyVerified: false,
      refundRequired: true,
      appointment,
      payment,
    };
  }

  // Confirm appointment and mark payment as Paid
  payment.status = 'Paid';
  payment.paidAt = new Date();
  payment.stripeSessionId = session.id;
  payment.paymentIntentId = paymentIntentId;
  payment.transactionId = paymentIntentId || session.id;
  payment.rawGatewayPayload = {
    id: session.id,
    payment_status: session.payment_status,
    amount_total: session.amount_total,
    currency: session.currency,
  };
  await payment.save();

  appointment.status = 'Confirmed';
  appointment.confirmedAt = new Date();
  if (appointment.mode === 'Online' && !appointment.meetingLink) {
    appointment.meetingLink = `https://meet.jit.si/CareSync-${appointment.bookingReference}`;
  }
  await appointment.save();

  const populated = await Appointment.findById(appointment._id)
    .populate({
      path: 'doctor',
      populate: { path: 'user', select: 'name avatarUrl' },
    })
    .populate('department', 'name')
    .populate('slot', 'date startTime endTime mode fee')
    .lean();

  return {
    alreadyVerified: false,
    refundRequired: false,
    appointment: populated,
    payment,
  };
}

/**
 * Cancels an unpaid Pending appointment and releases the 15-minute slot hold.
 */
export async function cancelUnpaidBooking({ appointmentId, patientUserId }) {
  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new AppError('Invalid appointment ID format', 400);
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new AppError('Appointment not found', 404);
  }

  if (!appointment.patient.equals(patientUserId)) {
    throw new AppError('You do not have permission to cancel this appointment', 403);
  }

  const payment = await Payment.findOne({ appointment: appointment._id });

  if (
    payment?.status === 'Paid' ||
    ['Confirmed', 'In-Progress', 'Completed'].includes(appointment.status)
  ) {
    throw new AppError(
      'Paid or confirmed appointments cannot be cancelled via checkout cancel',
      409
    );
  }

  if (appointment.status === 'Pending') {
    appointment.status = 'Cancelled';
    appointment.cancelledAt = new Date();
    await appointment.save();
  }

  if (payment && payment.status === 'Unpaid') {
    payment.status = 'Cancelled';
    await payment.save();
  }

  await Slot.updateOne(
    {
      _id: appointment.slot,
      status: 'Held',
      heldBy: patientUserId,
    },
    {
      $set: {
        status: 'Available',
        heldBy: null,
        holdExpiresAt: null,
        bookedAppointment: null,
      },
    }
  );

  return { appointment, payment };
}
