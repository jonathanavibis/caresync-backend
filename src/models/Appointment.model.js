import mongoose from 'mongoose';

const medicationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    dosage: { type: String, required: true, trim: true },
    frequency: { type: String, required: true, trim: true },
    duration: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const appointmentSchema = new mongoose.Schema(
  {
    bookingReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
    },
    slot: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Slot',
      required: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    mode: {
      type: String,
      enum: ['In-Person', 'Online'],
      required: true,
    },
    originalFee: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountPercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    membershipPlanSnapshot: {
      type: String,
      default: 'CareSync Basic',
    },
    feeSnapshot: {
      type: Number,
      required: true,
      min: 0,
    },
    symptoms: {
      type: String,
      required: [true, 'Symptoms description is required'],
      trim: true,
      maxlength: [1500, 'Symptoms cannot exceed 1500 characters'],
    },
    patientHistorySnapshot: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['Pending', 'Confirmed', 'In-Progress', 'Completed', 'Cancelled', 'Expired'],
      default: 'Pending',
    },
    attendanceStatus: {
      type: String,
      enum: ['NotMarked', 'Present', 'No-Show'],
      default: 'NotMarked',
    },
    prescription: {
      diagnosis: { type: String, default: '', trim: true },
      medications: { type: [medicationSchema], default: [] },
      instructions: { type: String, default: '', trim: true },
      followUpDate: { type: String, default: '', trim: true },
    },
    consultationNotes: {
      type: String,
      default: '',
      trim: true,
    },
    meetingLink: {
      type: String,
      default: '',
      trim: true,
    },
    holdExpiresAt: {
      type: Date,
      default: null,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

appointmentSchema.index({ patient: 1, createdAt: -1 });
appointmentSchema.index({ doctor: 1, status: 1, createdAt: -1 });
appointmentSchema.index({ slot: 1, status: 1 });

export const Appointment =
  mongoose.models.Appointment || mongoose.model('Appointment', appointmentSchema);
