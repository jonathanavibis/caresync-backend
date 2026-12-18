import { User } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { getStripeClient, retrieveStripeSession } from './stripe.service.js';
import { sanitizeUser } from './auth.service.js';

export const MEMBERSHIP_PLANS = [
  {
    id: 'free',
    name: 'CareSync Basic',
    price: 0,
    currency: 'BDT',
    durationDays: 0,
    durationLabel: 'Forever Free',
    discountPercent: 0,
    description: 'Essential access to verified doctor discovery and standard appointment booking.',
    facilities: [
      'Book BMDC-verified specialists across 6 departments',
      '15-minute atomic slot reservation during checkout',
      'Downloadable Stripe PDF payment receipts',
      'Standard CareSync support ticket desk',
    ],
  },
  {
    id: 'plus_monthly',
    name: 'CareSync Plus',
    price: 499,
    currency: 'BDT',
    durationDays: 30,
    durationLabel: '30 Days',
    discountPercent: 15,
    popular: true,
    description: 'Monthly patient membership with 15% off every consultation fee and priority care.',
    facilities: [
      '15% discount on all In-Person & Online consultation fees',
      'Priority telehealth room & scheduling assistance',
      'Unlimited AI Health Assistant symptom triage',
      'Full prescription & clinical notes PDF archive',
    ],
  },
  {
    id: 'family_annual',
    name: 'CareSync Family Care',
    price: 4990,
    currency: 'BDT',
    durationDays: 365,
    durationLabel: '365 Days',
    discountPercent: 25,
    description: 'Annual membership with maximum 25% consultation savings and priority billing desk.',
    facilities: [
      '25% discount on all In-Person & Online consultation fees',
      '365 days of uninterrupted active membership coverage',
      'Dedicated billing & refund priority coordination',
      'Unlimited AI Health Assistant symptom triage',
    ],
  },
];

export function getPlanById(planId) {
  return MEMBERSHIP_PLANS.find((p) => p.id === planId) || null;
}

/**
 * Checks if a user's membership is active or expired, persists expiry if needed,
 * and returns the normalized active membership summary for server-side pricing.
 */
export async function syncAndGetMembershipStatus(userDoc) {
  const basicPlan = getPlanById('free');
  if (!userDoc) {
    return {
      isActive: false,
      isExpired: false,
      plan: 'free',
      planName: basicPlan.name,
      discountPercent: 0,
      facilities: basicPlan.facilities,
      status: 'inactive',
      startedAt: null,
      expiresAt: null,
    };
  }

  const m = userDoc.membership || {};
  const now = new Date();

  if (m.status === 'active' && m.plan && m.plan !== 'free') {
    if (m.expiresAt && new Date(m.expiresAt) <= now) {
      // Handle expired membership cleanly: mark expired and strip discount
      userDoc.membership.status = 'expired';
      userDoc.membership.discountPercent = 0;
      await userDoc.save();

      return {
        isActive: false,
        isExpired: true,
        plan: m.plan,
        planName: m.planName || getPlanById(m.plan)?.name || 'Expired Membership',
        discountPercent: 0,
        facilities: [],
        status: 'expired',
        startedAt: m.startedAt,
        expiresAt: m.expiresAt,
      };
    }

    const planDef = getPlanById(m.plan);
    return {
      isActive: true,
      isExpired: false,
      plan: m.plan,
      planName: planDef?.name || m.planName || 'CareSync Plus',
      discountPercent: planDef?.discountPercent ?? m.discountPercent ?? 0,
      facilities: planDef?.facilities || m.facilities || [],
      status: 'active',
      startedAt: m.startedAt,
      expiresAt: m.expiresAt,
      transactionId: m.transactionId || '',
    };
  }

  return {
    isActive: false,
    isExpired: m.status === 'expired',
    plan: m.status === 'expired' ? m.plan : 'free',
    planName: m.status === 'expired' ? m.planName : basicPlan.name,
    discountPercent: 0,
    facilities: m.status === 'expired' ? [] : basicPlan.facilities,
    status: m.status || 'inactive',
    startedAt: m.startedAt || null,
    expiresAt: m.expiresAt || null,
  };
}

/**
 * Computes original price, server-side membership discount, and final price from DB slot fee.
 */
export async function calculateServerConsultationPrice(baseFee, userDoc) {
  const originalFee = Math.max(0, Number(baseFee) || 0);
  const membership = await syncAndGetMembershipStatus(userDoc);
  const discountPercent = membership.isActive ? membership.discountPercent : 0;
  const discountAmount = Math.round((originalFee * discountPercent) / 100);
  const finalFee = Math.max(0, originalFee - discountAmount);

  return {
    originalFee,
    discountPercent,
    discountAmount,
    finalFee,
    membershipPlanName: membership.isActive ? membership.planName : 'CareSync Basic',
    membershipActive: membership.isActive,
  };
}

export async function createMembershipCheckoutSession({ user, planId, clientOrigin }) {
  const plan = getPlanById(planId);
  if (!plan || plan.price <= 0) {
    throw new AppError('Please choose a valid paid CareSync membership plan', 400);
  }

  const currentStatus = await syncAndGetMembershipStatus(user);
  if (currentStatus.isActive) {
    throw new AppError(
      `You already have an active ${currentStatus.planName} membership until ${new Date(
        currentStatus.expiresAt
      ).toLocaleDateString('en-GB')}. Only one active membership is allowed at a time.`,
      409
    );
  }

  const stripe = getStripeClient();
  const unitAmount = Math.round(plan.price * 100);

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: user.email,
    line_items: [
      {
        price_data: {
          currency: plan.currency.toLowerCase(),
          unit_amount: unitAmount,
          product_data: {
            name: `${plan.name} (${plan.durationLabel})`,
            description: `${plan.discountPercent}% consultation discount · ${plan.description}`,
          },
        },
        quantity: 1,
      },
    ],
    metadata: {
      type: 'membership',
      planId: plan.id,
      userId: user._id.toString(),
    },
    success_url: `${clientOrigin}/dashboard/patient?tab=membership&mem_session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientOrigin}/dashboard/patient?tab=membership&mem_cancelled=1`,
  });

  return { checkoutUrl: session.url, sessionId: session.id, plan };
}

export async function verifyAndActivateMembership({ sessionId, userId }) {
  const session = await retrieveStripeSession(sessionId);

  if (session.metadata?.type !== 'membership') {
    throw new AppError('Invalid membership checkout session', 400);
  }

  if (session.metadata?.userId !== userId.toString()) {
    throw new AppError('You do not have permission to verify this membership payment', 403);
  }

  const plan = getPlanById(session.metadata?.planId);
  if (!plan || plan.price <= 0) {
    throw new AppError('Membership plan not found', 404);
  }

  if (session.payment_status !== 'paid') {
    throw new AppError('Stripe membership payment has not been completed', 400);
  }

  const expectedAmount = Math.round(plan.price * 100);
  if (
    Number(session.amount_total) !== expectedAmount ||
    String(session.currency || '').toLowerCase() !== plan.currency.toLowerCase()
  ) {
    throw new AppError('Membership payment amount or currency mismatch', 400);
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  // Idempotent if already activated with this same Stripe session
  if (
    user.membership?.status === 'active' &&
    user.membership?.stripeSessionId === session.id
  ) {
    return { alreadyVerified: true, user: sanitizeUser(user), plan };
  }

  // Enforce one active membership at a time
  const currentStatus = await syncAndGetMembershipStatus(user);
  if (currentStatus.isActive) {
    throw new AppError(
      `User already has an active ${currentStatus.planName} membership`,
      409
    );
  }

  const paymentIntentId =
    typeof session.payment_intent === 'object'
      ? session.payment_intent?.id || ''
      : session.payment_intent || '';

  const now = new Date();
  const expiresAt = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);

  user.membership = {
    plan: plan.id,
    planName: plan.name,
    discountPercent: plan.discountPercent,
    facilities: plan.facilities,
    status: 'active',
    stripeSessionId: session.id,
    transactionId: paymentIntentId || session.id,
    amountPaid: plan.price,
    currency: plan.currency,
    startedAt: now,
    expiresAt,
  };
  await user.save();

  return { alreadyVerified: false, user: sanitizeUser(user), plan };
}

export async function cancelUserMembership(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const basic = getPlanById('free');
  user.membership = {
    plan: 'free',
    planName: basic.name,
    discountPercent: 0,
    facilities: basic.facilities,
    status: 'cancelled',
    stripeSessionId: user.membership?.stripeSessionId || '',
    transactionId: user.membership?.transactionId || '',
    amountPaid: user.membership?.amountPaid || 0,
    currency: 'BDT',
    startedAt: user.membership?.startedAt || null,
    expiresAt: null,
  };
  await user.save();

  return sanitizeUser(user);
}
