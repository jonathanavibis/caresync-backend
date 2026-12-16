import mongoose from 'mongoose';

const doctorProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: [true, 'Department is required'],
    },
    specialty: {
      type: String,
      required: [true, 'Medical specialty is required'],
      trim: true,
    },
    qualifications: {
      type: String,
      required: [true, 'Medical qualifications are required'],
      trim: true,
    },
    registrationNumber: {
      type: String,
      required: [true, 'Medical registration number is required'],
      unique: true,
      trim: true,
    },
    licenseImageUrl: {
      type: String,
      default: '',
      trim: true,
    },
    experienceYears: {
      type: Number,
      default: 1,
      min: [0, 'Experience years cannot be negative'],
    },
    consultationFee: {
      type: Number,
      required: [true, 'Consultation fee is required'],
      min: [0, 'Consultation fee cannot be negative'],
    },
    clinicName: {
      type: String,
      required: [true, 'Clinic name is required'],
      trim: true,
    },
    location: {
      type: String,
      required: [true, 'Clinic location is required'],
      trim: true,
    },
    bio: {
      type: String,
      default: '',
      trim: true,
      maxlength: [1500, 'Bio cannot exceed 1500 characters'],
    },
    languages: {
      type: [String],
      default: ['English', 'Bengali'],
    },
    consultationModes: {
      type: [String],
      enum: ['In-Person', 'Online'],
      default: ['In-Person', 'Online'],
    },
    verificationStatus: {
      type: String,
      enum: ['Unverified', 'Pending', 'Verified', 'Suspended'],
      default: 'Pending',
    },
    badge: {
      type: String,
      enum: ['None', 'Verified', 'Top Specialist', 'Senior Consultant'],
      default: 'None',
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    ratingAverage: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    reviewCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

doctorProfileSchema.index({ verificationStatus: 1, department: 1, consultationFee: 1 });
doctorProfileSchema.index({ location: 1, verificationStatus: 1 });

export const DoctorProfile =
  mongoose.models.DoctorProfile || mongoose.model('DoctorProfile', doctorProfileSchema);
