import mongoose from 'mongoose';
import { Appointment, DoctorProfile, Payment, Review, Slot } from '../models/index.js';
import {
  cancelUnpaidBooking,
  createBookingAndCheckout,
} from '../services/booking.service.js';
import { calculateServerConsultationPrice } from '../services/membership.service.js';
import { resolveClientOrigin } from '../services/stripe.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ALLOWED_ATTENDANCE = ['NotMarked', 'Present', 'No-Show'];

export const getBookingPricePreview = asyncHandler(async (req, res) => {
  const { slotId } = req.query;
  if (!mongoose.Types.ObjectId.isValid(slotId)) {
    throw new AppError('Invalid slot ID format', 400);
  }
  const slot = await Slot.findById(slotId).select('fee').lean();
  if (!slot) {
    throw new AppError('Consultation slot not found', 404);
  }
  const pricing = await calculateServerConsultationPrice(slot.fee, req.user);
  res.status(200).json({
    success: true,
    pricing,
  });
});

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
  const [payments, reviews] = await Promise.all([
    Payment.find({ appointment: { $in: appointmentIds } }).lean(),
    Review.find({ appointment: { $in: appointmentIds } }).lean(),
  ]);

  const paymentMap = new Map(payments.map((p) => [p.appointment.toString(), p]));
  const reviewMap = new Map(reviews.map((r) => [r.appointment.toString(), r]));

  const data = appointments.map((appt) => ({
    ...appt,
    payment: paymentMap.get(appt._id.toString()) || null,
    review: reviewMap.get(appt._id.toString()) || null,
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

export const getAppointmentReceipt = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid appointment ID format', 400);
  }

  const appointment = await Appointment.findById(id)
    .populate('patient', 'name email phone')
    .populate({
      path: 'doctor',
      select: 'specialty qualifications registrationNumber clinicName location badge',
      populate: { path: 'user', select: 'name' },
    })
    .populate('department', 'name')
    .populate('slot', 'date startTime endTime mode fee')
    .lean();

  if (!appointment) {
    throw new AppError('Appointment not found', 404);
  }

  const isPatientOwner = appointment.patient?._id?.toString() === req.user._id.toString();
  let isDoctorOwner = false;
  if (req.user.role === 'operator') {
    const docProfile = await DoctorProfile.findOne({ user: req.user._id }).select('_id').lean();
    isDoctorOwner = docProfile?._id?.toString() === appointment.doctor?._id?.toString();
  }

  if (!isPatientOwner && !isDoctorOwner && req.user.role !== 'admin') {
    throw new AppError('You do not have permission to access this receipt', 403);
  }

  const payment = await Payment.findOne({ appointment: appointment._id }).lean();
  if (!payment || payment.status !== 'Paid') {
    throw new AppError('PDF receipt is only available for paid appointments', 400);
  }

  res.status(200).json({
    success: true,
    receipt: {
      bookingReference: appointment.bookingReference,
      transactionId: payment.transactionId,
      stripeSessionId: payment.stripeSessionId,
      paymentStatus: payment.status,
      gatewayMethod: payment.gatewayMethod,
      amount: payment.amount,
      originalFee: appointment.originalFee || payment.amount,
      discountPercent: appointment.discountPercent || 0,
      discountAmount: appointment.discountAmount || 0,
      membershipPlanSnapshot: appointment.membershipPlanSnapshot || 'CareSync Basic',
      currency: payment.currency,
      paidAt: payment.paidAt,
      patient: {
        name: appointment.patient?.name || '',
        email: appointment.patient?.email || '',
        phone: appointment.patient?.phone || '',
      },
      doctor: {
        name: appointment.doctor?.user?.name || '',
        specialty: appointment.doctor?.specialty || '',
        qualifications: appointment.doctor?.qualifications || '',
        registrationNumber: appointment.doctor?.registrationNumber || '',
        clinicName: appointment.doctor?.clinicName || '',
        location: appointment.doctor?.location || '',
      },
      department: appointment.department?.name || '',
      slot: appointment.slot || {},
      mode: appointment.mode,
      appointmentStatus: appointment.status,
    },
  });
});

export const getOperatorQueue = asyncHandler(async (req, res) => {
  const doctorProfile = await DoctorProfile.findOne({ user: req.user._id }).lean();
  if (!doctorProfile) {
    return res.status(200).json({
      success: true,
      appointments: [],
    });
  }

  const appointments = await Appointment.find({
    doctor: doctorProfile._id,
    status: { $in: ['Pending', 'Confirmed', 'In-Progress', 'Completed'] },
  })
    .populate('patient', 'name email phone gender bloodGroup medicalHistory')
    .populate('department', 'name')
    .populate('slot', 'date startTime endTime mode fee')
    .sort({ createdAt: -1 })
    .lean();

  const apptIds = appointments.map((a) => a._id);
  const payments = await Payment.find({ appointment: { $in: apptIds } }).lean();
  const paymentMap = new Map(payments.map((p) => [p.appointment.toString(), p]));

  const queue = appointments.map((appt) => ({
    ...appt,
    payment: paymentMap.get(appt._id.toString()) || null,
  }));

  res.status(200).json({
    success: true,
    appointments: queue,
  });
});

export const updateAppointmentStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid appointment ID format', 400);
  }

  const doctorProfile = await DoctorProfile.findOne({ user: req.user._id }).select('_id').lean();
  if (!doctorProfile) {
    throw new AppError('Operator doctor profile not found', 403);
  }

  const appointment = await Appointment.findById(id);
  if (!appointment) {
    throw new AppError('Appointment not found', 404);
  }

  if (!appointment.doctor.equals(doctorProfile._id)) {
    throw new AppError('You do not have permission to update this appointment', 403);
  }

  const { status, attendanceStatus } = req.body || {};

  if (attendanceStatus !== undefined) {
    if (!ALLOWED_ATTENDANCE.includes(attendanceStatus)) {
      throw new AppError('Invalid attendance status', 400);
    }
    appointment.attendanceStatus = attendanceStatus;
  }

  if (status && status !== appointment.status) {
    const validTransitions = {
      Pending: ['In-Progress'],
      Confirmed: ['In-Progress'],
      'In-Progress': ['Completed'],
    };

    const allowedNext = validTransitions[appointment.status] || [];
    if (!allowedNext.includes(status)) {
      throw new AppError(
        `Invalid status transition from ${appointment.status} to ${status}`,
        400
      );
    }

    appointment.status = status;
    if (status === 'In-Progress' && appointment.attendanceStatus === 'NotMarked') {
      appointment.attendanceStatus = 'Present';
    }
    if (status === 'Completed') {
      appointment.completedAt = new Date();
      if (appointment.attendanceStatus === 'NotMarked') {
        appointment.attendanceStatus = 'Present';
      }
    }
  }

  await appointment.save();

  res.status(200).json({
    success: true,
    message: 'Appointment status updated',
    appointment,
  });
});

export const saveAppointmentPrescription = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid appointment ID format', 400);
  }

  const doctorProfile = await DoctorProfile.findOne({ user: req.user._id }).select('_id').lean();
  if (!doctorProfile) {
    throw new AppError('Operator doctor profile not found', 403);
  }

  const appointment = await Appointment.findById(id);
  if (!appointment) {
    throw new AppError('Appointment not found', 404);
  }

  if (!appointment.doctor.equals(doctorProfile._id)) {
    throw new AppError('You do not have permission to update this prescription', 403);
  }

  if (['Cancelled', 'Expired'].includes(appointment.status)) {
    throw new AppError('Cannot write clinical notes for a cancelled or expired visit', 400);
  }

  const {
    diagnosis = '',
    medications = [],
    instructions = '',
    followUpDate = '',
    consultationNotes = '',
  } = req.body || {};

  const cleanedMeds = Array.isArray(medications)
    ? medications
        .filter((m) => m && m.name?.trim())
        .map((m) => ({
          name: String(m.name).trim(),
          dosage: String(m.dosage || 'As directed').trim(),
          frequency: String(m.frequency || 'Once daily').trim(),
          duration: String(m.duration || '7 days').trim(),
        }))
    : [];

  appointment.prescription = {
    diagnosis: String(diagnosis || '').trim(),
    medications: cleanedMeds,
    instructions: String(instructions || '').trim(),
    followUpDate: String(followUpDate || '').trim(),
  };
  appointment.consultationNotes = String(consultationNotes || '').trim();

  await appointment.save();

  res.status(200).json({
    success: true,
    message: 'Prescription and consultation notes saved',
    appointment,
  });
});
