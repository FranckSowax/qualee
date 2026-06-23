/**
 * Stripe Payment Client
 *
 * Flow: Checkout Session → hosted payment page → webhook / status poll → fulfillment.
 */

import Stripe from 'stripe';

let _stripe: Stripe | null = null;

/**
 * Lazily-instantiated Stripe client. Throws if STRIPE_SECRET_KEY is missing
 * so the failure is explicit at call time rather than at module load.
 */
export function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error('STRIPE_SECRET_KEY manquant');
    _stripe = new Stripe(key);
  }
  return _stripe;
}

/** Unique reference linking our DB record to the Stripe Checkout session. */
export function generateExternalReference(): string {
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `QUALEE_${timestamp}_${random}`;
}

interface CheckoutParams {
  amountEur: number;
  productName: string;
  email?: string | null;
  externalReference: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
}

/**
 * Create a one-time Checkout Session for a subscription payment.
 * Uses dynamic price_data (EUR) so no Stripe Product/Price setup is required.
 */
export async function createCheckoutSession(params: CheckoutParams): Promise<Stripe.Checkout.Session> {
  const stripe = getStripe();

  return stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    line_items: [
      {
        price_data: {
          currency: 'eur',
          product_data: { name: params.productName },
          unit_amount: Math.round(params.amountEur * 100),
        },
        quantity: 1,
      },
    ],
    customer_email: params.email || undefined,
    client_reference_id: params.externalReference,
    metadata: params.metadata,
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
  });
}

/** Map a Stripe Checkout session to our internal payment status vocabulary. */
export function mapSessionStatus(
  session: Stripe.Checkout.Session
): 'pending' | 'processing' | 'completed' | 'expired' {
  if (session.status === 'complete' && session.payment_status === 'paid') return 'completed';
  if (session.status === 'expired') return 'expired';
  if (session.payment_status === 'paid') return 'completed';
  return 'pending';
}
