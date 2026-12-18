import { runAiPatientChat, runAiSymptomTriage } from '../services/ai.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const triageSymptoms = asyncHandler(async (req, res) => {
  const { symptoms, age, duration, mode } = req.body || {};

  const result = await runAiSymptomTriage({
    symptoms,
    age,
    duration,
    mode,
  });

  res.status(200).json({
    success: true,
    triage: result,
  });
});

export const chatWithAssistant = asyncHandler(async (req, res) => {
  const { messages } = req.body || {};

  const result = await runAiPatientChat({ messages });

  res.status(200).json({
    success: true,
    ...result,
  });
});
