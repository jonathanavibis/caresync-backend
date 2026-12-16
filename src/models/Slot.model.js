import mongoose from 'mongoose';

const slotSchema = new mongoose.Schema(
  {
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
    },
    date: {
      type: String,
      required: [true, 'Slot date (YYYY-MM-DD) is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must follow YYYY-MM-DD format'],
    },
    startTime: {
      type: String,
      required: [true, 'Start time (HH:mm) is required'],
      match: [/^\d{2}:\d{2}$/, 'Start time must follow HH:mm 24-hour format'],
    },
    endTime: {
      type: String,
      required: [true, 'End time (HH:mm) is required'],
      match: [/^\d{2}:\d{2}$/, 'End time must follow HH:mm 24-hour format'],
    },
    startDateTimeUtc: {
      type: Date,
      required: true,
    },
    endDateTimeUtc: {
      type: Date,
      required: true,
    },
    fee: {
      type: Number,
      required: [true, 'Slot fee is required'],
      min: [0, 'Slot fee cannot be negative'],
    },
    mode: {
      type: String,
      enum: {
        values: ['In-Person', 'Online'],
        message: 'Mode must be In-Person or Online',
      },
      required: [true, 'Consultation mode is required'],
    },
    status: {
      type: String,
      enum: ['Available', 'Held', 'Booked'],
      default: 'Available',
    },
    heldBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    holdExpiresAt: {
      type: Date,
      default: null,
    },
    bookedAppointment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

slotSchema.index({ doctor: 1, date: 1, startTime: 1 }, { unique: true });
slotSchema.index({ doctor: 1, startDateTimeUtc: 1, status: 1 });

export const Slot = mongoose.models.Slot || mongoose.model('Slot', slotSchema);
