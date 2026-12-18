import { getOperatorAnalyticsData } from '../services/analytics.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getOperatorAnalytics = asyncHandler(async (req, res) => {
  const analytics = await getOperatorAnalyticsData(req.user._id);

  res.status(200).json({
    success: true,
    analytics,
  });
});
