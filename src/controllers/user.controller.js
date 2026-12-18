import mongoose from 'mongoose';
import { Department, DoctorProfile, User } from '../models/index.js';
import { sanitizeUser } from '../services/auth.service.js';
import { uploadImageToImgbb } from '../services/imgbb.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ALLOWED_GENDERS = ['', 'Male', 'Female', 'Other'];
const ALLOWED_BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const ALLOWED_MODES = ['In-Person', 'Online'];

export const updateProfile = asyncHandler(async (req, res) => {
  const {
    name,
    avatarUrl,
    phone,
    gender,
    dateOfBirth,
    bloodGroup,
    address,
    medicalHistory,
  } = req.body || {};

  const updates = {};

  if (typeof name === 'string') {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      throw new AppError('Name must be at least 2 characters', 400);
    }
    updates.name = trimmed;
  }
  if (typeof avatarUrl === 'string') {
    updates.avatarUrl = avatarUrl.trim();
  }
  if (typeof phone === 'string') {
    updates.phone = phone.trim();
  }
  if (typeof gender === 'string') {
    if (!ALLOWED_GENDERS.includes(gender)) {
      throw new AppError('Invalid gender value', 400);
    }
    updates.gender = gender;
  }
  if (typeof dateOfBirth === 'string') {
    updates.dateOfBirth = dateOfBirth.trim();
  }
  if (typeof bloodGroup === 'string') {
    if (!ALLOWED_BLOOD_GROUPS.includes(bloodGroup)) {
      throw new AppError('Invalid blood group value', 400);
    }
    updates.bloodGroup = bloodGroup;
  }
  if (typeof address === 'string') {
    updates.address = address.trim();
  }
  if (typeof medicalHistory === 'string') {
    updates.medicalHistory = medicalHistory.trim();
  }

  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { new: true, runValidators: true }
  );

  const doctorProfile =
    updatedUser.role === 'operator'
      ? await DoctorProfile.findOne({ user: updatedUser._id }).populate('department', 'name slug')
      : null;

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully',
    user: sanitizeUser(updatedUser),
    doctorProfile,
  });
});

export const uploadProfileImage = asyncHandler(async (req, res) => {
  const { imageBase64, name } = req.body || {};
  const result = await uploadImageToImgbb(
    imageBase64,
    name || `caresync-${req.user._id.toString()}`
  );

  res.status(200).json({
    success: true,
    message: 'Image uploaded successfully',
    url: result.url,
  });
});

export const submitOperatorApplication = asyncHandler(async (req, res) => {
  const {
    departmentId,
    specialty,
    qualifications,
    registrationNumber,
    licenseImageUrl,
    experienceYears,
    consultationFee,
    clinicName,
    location,
    bio,
    languages,
    consultationModes,
  } = req.body || {};

  if (
    !departmentId ||
    !specialty?.trim() ||
    !qualifications?.trim() ||
    !registrationNumber?.trim() ||
    !clinicName?.trim() ||
    !location?.trim() ||
    !licenseImageUrl?.trim()
  ) {
    throw new AppError(
      'Department, specialty, qualifications, registration number, clinic name, location, and license image are required',
      400
    );
  }

  const department = await Department.findById(departmentId);
  if (!department || !department.isActive) {
    throw new AppError('Selected department was not found', 404);
  }

  const numericFee = Number(consultationFee);
  if (!Number.isFinite(numericFee) || numericFee < 0) {
    throw new AppError('Consultation fee must be a valid non-negative number', 400);
  }

  const numericExperience = Number(experienceYears ?? 0);
  if (!Number.isFinite(numericExperience) || numericExperience < 0) {
    throw new AppError('Experience years must be a valid non-negative number', 400);
  }

  const filteredModes = Array.isArray(consultationModes)
    ? consultationModes.filter((mode) => ALLOWED_MODES.includes(mode))
    : ['In-Person', 'Online'];

  const modesToSave = filteredModes.length > 0 ? filteredModes : ['In-Person'];

  const languagesToSave = Array.isArray(languages)
    ? languages.map((l) => String(l).trim()).filter(Boolean)
    : ['English', 'Bengali'];

  const existingProfile = await DoctorProfile.findOne({ user: req.user._id });
  const regNum = registrationNumber.trim();
  const licenseUrl = licenseImageUrl.trim();

  // Require re-verification if a verified doctor changes their registration number or license proof
  let nextVerificationStatus = 'Pending';
  let nextBadge = 'None';
  let nextVerifiedAt = null;
  let nextVerifiedBy = null;

  if (
    existingProfile &&
    existingProfile.verificationStatus === 'Verified' &&
    existingProfile.registrationNumber === regNum &&
    existingProfile.licenseImageUrl === licenseUrl
  ) {
    nextVerificationStatus = 'Verified';
    nextBadge = existingProfile.badge;
    nextVerifiedAt = existingProfile.verifiedAt;
    nextVerifiedBy = existingProfile.verifiedBy;
  } else if (existingProfile && existingProfile.verificationStatus === 'Suspended') {
    nextVerificationStatus = 'Suspended';
    nextBadge = existingProfile.badge;
  }

  const doctorProfile = await DoctorProfile.findOneAndUpdate(
    { user: req.user._id },
    {
      $set: {
        user: req.user._id,
        department: department._id,
        specialty: specialty.trim(),
        qualifications: qualifications.trim(),
        registrationNumber: regNum,
        licenseImageUrl: licenseUrl,
        experienceYears: numericExperience,
        consultationFee: numericFee,
        clinicName: clinicName.trim(),
        location: location.trim(),
        bio: typeof bio === 'string' ? bio.trim() : '',
        languages: languagesToSave.length ? languagesToSave : ['English', 'Bengali'],
        consultationModes: modesToSave,
        verificationStatus: nextVerificationStatus,
        badge: nextBadge,
        verifiedAt: nextVerifiedAt,
        verifiedBy: nextVerifiedBy,
      },
    },
    { upsert: true, new: true, runValidators: true }
  ).populate('department', 'name slug');

  res.status(200).json({
    success: true,
    message:
      nextVerificationStatus === 'Verified'
        ? 'Doctor profile updated successfully'
        : 'Operator verification application submitted for admin review',
    doctorProfile,
  });
});

export const toggleWishlistDoctor = asyncHandler(async (req, res) => {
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

  const user = await User.findById(req.user._id);
  const existingIndex = (user.wishlist || []).findIndex(
    (id) => id.toString() === doctorId
  );

  let saved = false;
  if (existingIndex >= 0) {
    user.wishlist.splice(existingIndex, 1);
    saved = false;
  } else {
    user.wishlist.push(doctor._id);
    saved = true;
  }

  await user.save();

  res.status(200).json({
    success: true,
    saved,
    message: saved ? 'Doctor saved to your wishlist' : 'Doctor removed from wishlist',
    wishlist: user.wishlist,
  });
});

export const getMyWishlist = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('wishlist').lean();
  const ids = user?.wishlist || [];

  const doctors =
    ids.length > 0
      ? await DoctorProfile.find({ _id: { $in: ids }, verificationStatus: 'Verified' })
          .populate('user', 'name avatarUrl')
          .populate('department', 'name slug icon')
          .lean()
      : [];

  res.status(200).json({
    success: true,
    doctors,
  });
});
