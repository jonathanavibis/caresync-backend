import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export const getHealth = asyncHandler(async (_req, res) => {
  await connectDB();
  const stateCode = mongoose.connection.readyState;

  res.status(200).json({
    success: true,
    service: 'caresync-server',
    status: 'ok',
    database: READY_STATES[stateCode] || 'unknown',
    timestamp: new Date().toISOString(),
  });
});
