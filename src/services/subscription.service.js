import { User } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { getStripeClient, retrieveStripeSession } from './stripe.service.js';
import { sanitizeUser } from './auth.service.js';

export const SUBSCRIPTION_PLANS = [
  {
    id: 'free',
    name: 'CareSync Basic',
    price: 0,
    currency: 'BDT',
    billingCycle: 'Forever Free',
    description: 'Essential verified specialist search and standard appointment booking.',
    features: [
      'Book BMDC-verified specialists',
      '15-minute atomic slot reservation',
      'Downloadable Stripe PDF receipts',
      'Standard support desk tickets',
    ],
  },
  {
    id: 'plus_monthly',
    name: 'CareSync Plus',
    price: 499,
    currency: 'BDT',
    billingCycle: 'Monthly',
    durationDays: 30,
    popular: true,
    description: 'Priority telehealth access, AI symptom summaries, and ongoing care perks.',
    features: [
      'Everything in CareSync Basic',
      'Priority slot & telehealth support',
      'Unlimited AI Health Assistant triage queries',
      'Full clinical notes & Rx PDF archive',
    ],
  },
  {
    id: 'family_annual',
    name: 'CareSync Family Care',
    price: 4990,
    currency: 'BDT',
    billingCycle: 'Yearly',
    durationDays: 365,
    description: 'Year-round specialist coordination and priority billing support for households.',
    features: [
      'Everything in CareSync Plus',
      '12-month uninterrupted membership',
      'Dedicated billing & refund priority line',
      '2 months free compared to monthly',
    ],
  },
];

export function getPlanById(planId) {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId) || null;
}

export async function createSubscriptionCheckoutSession({ user, planId, clientOrigin }) {
  const plan = getPlanById(planId);
  if (!plan || plan.price <= 0) {
    throw new AppError('Please choose a valid paid CareSync membership plan', 400);
  }

  if (
    user.subscription?.status === 'active' &&
    user.subscription?.plan === plan.id &&
    user.subscription?.expiresAt &&
    new Date(user.subscription.expiresAt) > new Date()
  ) {
    throw new AppError(`You already have an active ${plan.name} membership`, 409);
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
            name: `${plan.name} (${plan.billingCycle})`,
            description: plan.description,
          },
        },
        quantity: 1,
      },
    ],
    metadata: {
      type: 'subscription',
      planId: plan.id,
      userId: user._id.toString(),
    },
    success_url: `${clientOrigin}/dashboard/patient?tab=subscription&sub_session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientOrigin}/dashboard/patient?tab=subscription&sub_cancelled=1`,
  });

  return { checkoutUrl: session.url, sessionId: session.id, plan };
}

export async function verifyAndActivateSubscription({ sessionId, userId }) {
  const session = await retrieveStripeSession(sessionId);

  if (session.metadata?.type !== 'subscription') {
    throw new AppError('Invalid subscription checkout session', 400);
  }

  if (session.metadata?.userId !== userId.toString()) {
    throw new AppError('You do not have permission to verify this subscription', 403);
  }

  const plan = getPlanById(session.metadata?.planId);
  if (!plan || plan.price <= 0) {
    throw new AppError('Subscription plan not found', 404);
  }

  if (session.payment_status !== 'paid') {
    throw new AppError('Stripe subscription payment is not completed yet', 400);
  }

  const expectedAmount = Math.round(plan.price * 100);
  if (
    Number(session.amount_total) !== expectedAmount ||
    String(session.currency || '').toLowerCase() !== plan.currency.toLowerCase()
  ) {
    throw new AppError('Subscription payment amount or currency mismatch', 400);
  }

  const paymentIntentId =
    typeof session.payment_intent === 'object'
      ? session.payment_intent?.id || ''
      : session.payment_intent || '';

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  // Idempotent return if already activated with this session
  if (
    user.subscription?.status === 'active' &&
    user.subscription?.stripeSessionId === session.id
  ) {
    return { alreadyVerified: true, user: sanitizeUser(user), plan };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + (plan.durationDays || 30) * 24 * 60 * 60 * 1000);

  user.subscription = {
    plan: plan.id,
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

export async function cancelUserSubscription(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  user.subscription = {
    plan: 'free',
    status: 'cancelled',
    stripeSessionId: user.subscription?.stripeSessionId || '',
    transactionId: user.subscription?.transactionId || '',
    amountPaid: user.subscription?.amountPaid || 0,
    currency: 'BDT',
    startedAt: user.subscription?.startedAt || null,
    expiresAt: null,
  };
  await user.save();

  return sanitizeUser(user);
}
