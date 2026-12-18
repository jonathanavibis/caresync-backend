import {
  cancelUserMembership,
  createMembershipCheckoutSession,
  MEMBERSHIP_PLANS,
  syncAndGetMembershipStatus,
  verifyAndActivateMembership,
} from '../services/membership.service.js';
import { resolveClientOrigin } from '../services/stripe.service.js';
import { sanitizeUser } from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listMembershipPlans = asyncHandler(async (_req, res) => {
  res.status(200).json({
    success: true,
    plans: MEMBERSHIP_PLANS,
  });
});

export const getMyMembership = asyncHandler(async (req, res) => {
  const membership = await syncAndGetMembershipStatus(req.user);
  res.status(200).json({
    success: true,
    membership,
    user: sanitizeUser(req.user),
  });
});

export const startMembershipCheckout = asyncHandler(async (req, res) => {
  const { planId } = req.body || {};
  const clientOrigin = resolveClientOrigin(req);

  const result = await createMembershipCheckoutSession({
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

export const verifyMembershipPayment = asyncHandler(async (req, res) => {
  const sessionId = req.body?.sessionId || req.query?.session_id;
  const result = await verifyAndActivateMembership({
    sessionId,
    userId: req.user._id,
  });

  res.status(200).json({
    success: true,
    message: result.alreadyVerified
      ? `${result.plan.name} membership is already active`
      : `${result.plan.name} membership activated!`,
    user: result.user,
    membership: result.user.membership,
  });
});

export const cancelMembership = asyncHandler(async (req, res) => {
  const updatedUser = await cancelUserMembership(req.user._id);
  res.status(200).json({
    success: true,
    message: 'Membership cancelled and switched back to CareSync Basic',
    user: updatedUser,
    membership: updatedUser.membership,
  });
});
