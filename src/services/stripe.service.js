import Stripe from 'stripe';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

let stripeInstance = null;

export function getStripeClient() {
  if (!env.stripeSecretKey) {
    throw new AppError('Stripe is not configured on the server (missing STRIPE_SECRET_KEY)', 503);
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(env.stripeSecretKey);
  }
  return stripeInstance;
}

/**
 * Resolves a safe client origin for Stripe Checkout success/cancel redirects.
 */
export function resolveClientOrigin(req) {
  const originHeader = req.headers.origin;
  if (originHeader && (env.clientUrls.includes(originHeader) || originHeader.startsWith('http://localhost:'))) {
    return originHeader.replace(/\/+$/, '');
  }
  const forwardedHost = req.headers['x-forwarded-host'];
  const forwardedProto = req.headers['x-forwarded-proto'] || 'https';
  if (forwardedHost && !forwardedHost.includes('caresync-backend')) {
    return `${forwardedProto}://${forwardedHost}`.replace(/\/+$/, '');
  }
  return (env.clientUrls[0] || 'http://localhost:3000').replace(/\/+$/, '');
}

/**
 * Creates a Stripe Hosted Checkout Session using server-computed amount from DB.
 */
export async function createStripeCheckoutSession({
  appointment,
  payment,
  doctorName,
  slot,
  patientEmail,
  clientOrigin,
}) {
  const stripe = getStripeClient();
  const unitAmount = Math.round(Number(appointment.feeSnapshot) * 100);

  if (!Number.isFinite(unitAmount) || unitAmount <= 0) {
    throw new AppError('Consultation fee must be greater than zero for Stripe Checkout', 400);
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: patientEmail,
    line_items: [
      {
        price_data: {
          currency: (payment.currency || 'BDT').toLowerCase(),
          unit_amount: unitAmount,
          product_data: {
            name: `CareSync Consultation — ${doctorName}`,
            description: `${slot.date} ${slot.startTime}-${slot.endTime} (Asia/Dhaka) · ${slot.mode} · Ref: ${appointment.bookingReference}`,
          },
        },
        quantity: 1,
      },
    ],
    metadata: {
      appointmentId: appointment._id.toString(),
      paymentId: payment._id.toString(),
      patientId: appointment.patient.toString(),
      bookingReference: appointment.bookingReference,
    },
    success_url: `${clientOrigin}/payment/success?session_id={CHECKOUT_SESSION_ID}&appointment_id=${appointment._id.toString()}`,
    cancel_url: `${clientOrigin}/payment/cancel?appointment_id=${appointment._id.toString()}`,
  });

  return session;
}

/**
 * Retrieves a Stripe Checkout Session directly from Stripe to verify payment status.
 */
export async function retrieveStripeSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') {
    throw new AppError('Stripe session_id is required', 400);
  }
  const stripe = getStripeClient();
  return stripe.checkout.sessions.retrieve(sessionId, {
    expand: ['payment_intent'],
  });
}
