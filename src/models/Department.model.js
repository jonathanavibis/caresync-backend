import mongoose from 'mongoose';

const departmentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Department name is required'],
      unique: true,
      trim: true,
    },
    slug: {
      type: String,
      required: [true, 'Department slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      required: [true, 'Department description is required'],
      trim: true,
    },
    icon: {
      type: String,
      default: 'Stethoscope',
      trim: true,
    },
    clinicLocation: {
      type: String,
      default: 'CareSync Flagship Clinic, Dhanmondi, Dhaka',
      trim: true,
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

export const Department =
  mongoose.models.Department || mongoose.model('Department', departmentSchema);
