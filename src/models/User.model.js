import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [80, 'Name cannot exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    passwordHash: {
      type: String,
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ['patient', 'operator', 'admin'],
        message: 'Role must be patient, operator, or admin',
      },
      default: 'patient',
    },
    authProvider: {
      type: String,
      enum: ['local', 'google', 'github'],
      default: 'local',
    },
    googleId: {
      type: String,
      sparse: true,
      unique: true,
    },
    githubId: {
      type: String,
      sparse: true,
      unique: true,
    },
    avatarUrl: {
      type: String,
      default: '',
      trim: true,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
    },
    gender: {
      type: String,
      enum: ['', 'Male', 'Female', 'Other'],
      default: '',
    },
    dateOfBirth: {
      type: String,
      default: '',
    },
    bloodGroup: {
      type: String,
      enum: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
      default: '',
    },
    address: {
      type: String,
      default: '',
      trim: true,
    },
    medicalHistory: {
      type: String,
      default: '',
      trim: true,
      maxlength: [2000, 'Medical history cannot exceed 2000 characters'],
    },
    wishlist: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'DoctorProfile',
      },
    ],
    membership: {
      plan: {
        type: String,
        enum: ['free', 'plus_monthly', 'family_annual'],
        default: 'free',
      },
      planName: {
        type: String,
        default: 'CareSync Basic',
      },
      discountPercent: {
        type: Number,
        default: 0,
      },
      facilities: {
        type: [String],
        default: [],
      },
      status: {
        type: String,
        enum: ['inactive', 'active', 'expired', 'cancelled'],
        default: 'inactive',
      },
      stripeSessionId: { type: String, default: '' },
      transactionId: { type: String, default: '' },
      amountPaid: { type: Number, default: 0 },
      currency: { type: String, default: 'BDT' },
      startedAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

export const User = mongoose.models.User || mongoose.model('User', userSchema);
