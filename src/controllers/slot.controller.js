import mongoose from 'mongoose';
import { DoctorProfile, Slot } from '../models/index.js';
import {
  getVerifiedDoctorForUser,
  releaseExpiredHoldsForDoctor,
  validateAndBuildSlotData,
} from '../services/slot.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getDoctorPublicSlots = asyncHandler(async (req, res) => {
  const { doctorId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(doctorId)) {
    throw new AppError('Invalid doctor ID format', 400);
  }

  const doctor = await DoctorProfile.findOne({
    _id: doctorId,
    verificationStatus: 'Verified',
  }).select('_id');

  if (!doctor) {
    throw new AppError('Verified specialist not found', 404);
  }

  await releaseExpiredHoldsForDoctor(doctor._id);

  const slots = await Slot.find({
    doctor: doctor._id,
    status: 'Available',
    startDateTimeUtc: { $gt: new Date() },
  })
    .sort({ startDateTimeUtc: 1 })
    .lean();

  res.status(200).json({
    success: true,
    slots,
  });
});

export const getMySlots = asyncHandler(async (req, res) => {
  const doctorProfile = await DoctorProfile.findOne({ user: req.user._id }).lean();

  if (!doctorProfile) {
    return res.status(200).json({
      success: true,
      verificationStatus: 'Unverified',
      slots: [],
    });
  }

  await releaseExpiredHoldsForDoctor(doctorProfile._id);

  const slots = await Slot.find({ doctor: doctorProfile._id })
    .sort({ startDateTimeUtc: 1 })
    .lean();

  res.status(200).json({
    success: true,
    verificationStatus: doctorProfile.verificationStatus,
    defaultFee: doctorProfile.consultationFee,
    slots,
  });
});

export const createSlot = asyncHandler(async (req, res) => {
  const doctorProfile = await getVerifiedDoctorForUser(req.user._id);
  const slotData = await validateAndBuildSlotData(doctorProfile._id, req.body);

  const slot = await Slot.create({
    doctor: doctorProfile._id,
    ...slotData,
    status: 'Available',
  });

  res.status(201).json({
    success: true,
    message: 'Consultation slot created successfully',
    slot,
  });
});

export const updateSlot = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid slot ID format', 400);
  }

  const doctorProfile = await getVerifiedDoctorForUser(req.user._id);
  await releaseExpiredHoldsForDoctor(doctorProfile._id);

  const slot = await Slot.findById(id);
  if (!slot) {
    throw new AppError('Consultation slot not found', 404);
  }

  if (!slot.doctor.equals(doctorProfile._id)) {
    throw new AppError('You do not have permission to edit this slot', 403);
  }

  if (slot.status !== 'Available') {
    throw new AppError(
      `Cannot edit a slot that is currently ${slot.status}`,
      409
    );
  }

  const mergedPayload = {
    date: req.body?.date ?? slot.date,
    startTime: req.body?.startTime ?? slot.startTime,
    endTime: req.body?.endTime ?? slot.endTime,
    fee: req.body?.fee ?? slot.fee,
    mode: req.body?.mode ?? slot.mode,
  };

  const validatedData = await validateAndBuildSlotData(
    doctorProfile._id,
    mergedPayload,
    slot._id
  );

  Object.assign(slot, validatedData);
  await slot.save();

  res.status(200).json({
    success: true,
    message: 'Consultation slot updated successfully',
    slot,
  });
});

export const deleteSlot = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid slot ID format', 400);
  }

  const doctorProfile = await getVerifiedDoctorForUser(req.user._id);
  await releaseExpiredHoldsForDoctor(doctorProfile._id);

  const slot = await Slot.findById(id);
  if (!slot) {
    throw new AppError('Consultation slot not found', 404);
  }

  if (!slot.doctor.equals(doctorProfile._id)) {
    throw new AppError('You do not have permission to delete this slot', 403);
  }

  if (slot.status !== 'Available') {
    throw new AppError(
      `Cannot delete a slot that is currently ${slot.status}`,
      409
    );
  }

  await slot.deleteOne();

  res.status(200).json({
    success: true,
    message: 'Consultation slot deleted successfully',
  });
});
