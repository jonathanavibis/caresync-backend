import { runAiSymptomTriage } from '../services/ai.service.js';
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
