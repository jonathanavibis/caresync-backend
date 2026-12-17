import { DoctorProfile, Slot } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { dhakaDateTimeToUtc } from '../utils/time.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const ALLOWED_MODES = ['In-Person', 'Online'];

/**
 * Resolves the authenticated operator's DoctorProfile from req.user._id and ensures Verified status.
 */
export async function getVerifiedDoctorForUser(userId) {
  const doctorProfile = await DoctorProfile.findOne({ user: userId });
  if (!doctorProfile) {
    throw new AppError(
      'Please submit your medical license application on your Profile before managing slots.',
      403
    );
  }
  if (doctorProfile.verificationStatus !== 'Verified') {
    throw new AppError(
      `Only verified doctors can manage consultation slots. Current status: ${doctorProfile.verificationStatus}.`,
      403
    );
  }
  return doctorProfile;
}

/**
 * Releases expired 15-minute holds for a doctor's slots.
 */
export async function releaseExpiredHoldsForDoctor(doctorId) {
  await Slot.updateMany(
    {
      doctor: doctorId,
      status: 'Held',
      holdExpiresAt: { $lte: new Date() },
    },
    {
      $set: { status: 'Available', heldBy: null, holdExpiresAt: null },
    }
  );
}

/**
 * Validates slot fields, converts Asia/Dhaka times to UTC, rejects past and overlapping windows.
 */
export async function validateAndBuildSlotData(
  doctorId,
  payload,
  excludeSlotId = null
) {
  const { date, startTime, endTime, fee, mode } = payload || {};

  if (!date || !DATE_REGEX.test(String(date).trim())) {
    throw new AppError('Valid date in YYYY-MM-DD format (Asia/Dhaka) is required', 400);
  }
  if (!startTime || !TIME_REGEX.test(String(startTime).trim())) {
    throw new AppError('Valid startTime in 24-hour HH:mm format is required', 400);
  }
  if (!endTime || !TIME_REGEX.test(String(endTime).trim())) {
    throw new AppError('Valid endTime in 24-hour HH:mm format is required', 400);
  }

  const trimmedDate = String(date).trim();
  const trimmedStart = String(startTime).trim();
  const trimmedEnd = String(endTime).trim();

  const startDateTimeUtc = dhakaDateTimeToUtc(trimmedDate, trimmedStart);
  const endDateTimeUtc = dhakaDateTimeToUtc(trimmedDate, trimmedEnd);

  if (
    Number.isNaN(startDateTimeUtc.getTime()) ||
    Number.isNaN(endDateTimeUtc.getTime())
  ) {
    throw new AppError('Invalid date or time combination for Asia/Dhaka timezone', 400);
  }

  if (endDateTimeUtc <= startDateTimeUtc) {
    throw new AppError('End time must be after start time', 400);
  }

  const now = new Date();
  if (startDateTimeUtc <= now) {
    throw new AppError(
      'Cannot schedule consultation slots in the past (Asia/Dhaka time)',
      400
    );
  }

  const numericFee = Number(fee);
  if (!Number.isFinite(numericFee) || numericFee < 0) {
    throw new AppError('Fee must be a valid non-negative amount in BDT', 400);
  }

  if (!ALLOWED_MODES.includes(mode)) {
    throw new AppError('Consultation mode must be In-Person or Online', 400);
  }

  // Check overlapping slots for the same doctor
  const overlapQuery = {
    doctor: doctorId,
    startDateTimeUtc: { $lt: endDateTimeUtc },
    endDateTimeUtc: { $gt: startDateTimeUtc },
  };
  if (excludeSlotId) {
    overlapQuery._id = { $ne: excludeSlotId };
  }

  const overlappingSlot = await Slot.findOne(overlapQuery).lean();
  if (overlappingSlot) {
    throw new AppError(
      `Time overlaps with an existing slot (${overlappingSlot.date} ${overlappingSlot.startTime}-${overlappingSlot.endTime})`,
      409
    );
  }

  return {
    date: trimmedDate,
    startTime: trimmedStart,
    endTime: trimmedEnd,
    startDateTimeUtc,
    endDateTimeUtc,
    fee: numericFee,
    mode,
  };
}
