import mongoose from 'mongoose';
import { Appointment, DoctorProfile, Review } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const createReview = asyncHandler(async (req, res) => {
  const { appointmentId, rating, comment = '' } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new AppError('Invalid appointment ID format', 400);
  }

  const numericRating = Number(rating);
  if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
    throw new AppError('Rating must be between 1 and 5', 400);
  }

  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) {
    throw new AppError('Appointment not found', 404);
  }

  if (!appointment.patient.equals(req.user._id)) {
    throw new AppError('You can only review your own completed appointments', 403);
  }

  if (appointment.status !== 'Completed') {
    throw new AppError('Reviews can only be submitted after consultation completion', 400);
  }

  const existing = await Review.findOne({ appointment: appointment._id });
  if (existing) {
    throw new AppError('You have already reviewed this appointment', 409);
  }

  const review = await Review.create({
    appointment: appointment._id,
    patient: req.user._id,
    doctor: appointment.doctor,
    rating: Math.round(numericRating),
    comment: String(comment || '').trim(),
  });

  // Recalculate doctor rating average & count using aggregation
  const stats = await Review.aggregate([
    { $match: { doctor: appointment.doctor } },
    {
      $group: {
        _id: '$doctor',
        avgRating: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ]);

  if (stats.length > 0) {
    await DoctorProfile.findByIdAndUpdate(appointment.doctor, {
      $set: {
        ratingAverage: Math.round(stats[0].avgRating * 10) / 10,
        reviewCount: stats[0].count,
      },
    });
  }

  res.status(201).json({
    success: true,
    message: 'Thank you for rating your consultation!',
    review,
  });
});

export const getDoctorReviews = asyncHandler(async (req, res) => {
  const { doctorId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(doctorId)) {
    throw new AppError('Invalid doctor ID format', 400);
  }

  const reviews = await Review.find({ doctor: doctorId })
    .populate('patient', 'name avatarUrl')
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  res.status(200).json({
    success: true,
    reviews,
  });
});
