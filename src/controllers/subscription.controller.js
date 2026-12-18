import {
  cancelUserSubscription,
  createSubscriptionCheckoutSession,
  SUBSCRIPTION_PLANS,
  verifyAndActivateSubscription,
} from '../services/subscription.service.js';
import { resolveClientOrigin } from '../services/stripe.service.js';
import { sanitizeUser } from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listPlans = asyncHandler(async (_req, res) => {
  res.status(200).json({
    success: true,
    plans: SUBSCRIPTION_PLANS,
  });
});

export const getMySubscription = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    subscription: req.user.subscription || { plan: 'free', status: 'inactive' },
    user: sanitizeUser(req.user),
  });
});

export const startSubscriptionCheckout = asyncHandler(async (req, res) => {
  const { planId } = req.body || {};
  const clientOrigin = resolveClientOrigin(req);

  const result = await createSubscriptionCheckoutSession({
    user: req.user,
    planId,
    clientOrigin,
  });

  res.status(200).json({
    success: true,
    message: `Redirecting to Stripe Checkout for ${result.plan.name}...`,
    checkoutUrl: result.checkoutUrl,
    sessionId: result.sessionId,
  });
});

export const verifySubscriptionPayment = asyncHandler(async (req, res) => {
  const sessionId = req.body?.sessionId || req.query?.session_id;
  const result = await verifyAndActivateSubscription({
    sessionId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: result.alreadyVerified
      ? `${result.plan.name} membership is already active`
      : `${result.plan.name} membership activated!`,
    user: result.user,
    subscription: result.user.subscription,
  });
});

export const cancelSubscription = asyncHandler(async (req, res) => {
  const updatedUser = await cancelUserSubscription(req.user._id);
  res.status(200).json({
    success: true,
    message: 'Membership cancelled and switched to CareSync Basic',
    user: updatedUser,
    subscription: updatedUser.subscription,
  });
});
