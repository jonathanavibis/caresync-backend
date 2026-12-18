import mongoose from 'mongoose';

const aiMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const aiConversationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    type: {
      type: String,
      enum: ['triage', 'chat'],
      required: true,
    },
    sessionKey: {
      type: String,
      default: '',
      trim: true,
    },
    inputText: {
      type: String,
      default: '',
      trim: true,
      maxlength: [2000, 'Input text too long'],
    },
    messages: {
      type: [aiMessageSchema],
      default: [],
    },
    aiReply: {
      type: String,
      default: '',
      trim: true,
    },
    urgencyLevel: {
      type: String,
      enum: ['', 'Self-Care', 'Routine', 'Urgent', 'Emergency'],
      default: '',
    },
    isEmergency: {
      type: Boolean,
      default: false,
    },
    recommendedDepartment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    suggestedDoctors: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'DoctorProfile',
      },
    ],
  },
  {
    timestamps: true,
  }
);

aiConversationSchema.index({ type: 1, createdAt: -1 });
aiConversationSchema.index({ user: 1, createdAt: -1 });

export const AiConversation =
  mongoose.models.AiConversation ||
  mongoose.model('AiConversation', aiConversationSchema);
