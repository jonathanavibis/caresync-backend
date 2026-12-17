import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    appointment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      unique: true,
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
    transactionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    stripeSessionId: {
      type: String,
      default: '',
      trim: true,
    },
    paymentIntentId: {
      type: String,
      default: '',
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'BDT',
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['Unpaid', 'Paid', 'Failed', 'Cancelled', 'RefundRequired', 'Refunded'],
      default: 'Unpaid',
    },
    gatewayMethod: {
      type: String,
      default: 'Stripe',
      trim: true,
    },
    rawGatewayPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    refundFlaggedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

paymentSchema.index({ patient: 1, createdAt: -1 });
paymentSchema.index({ doctor: 1, status: 1, paidAt: -1 });
paymentSchema.index({ stripeSessionId: 1 });

export const Payment = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
