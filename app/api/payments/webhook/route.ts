import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import { getStripe } from '@/lib/payments/stripe';
import { fulfillSubscriptionPayment } from '@/lib/payments/fulfillment';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Stripe needs the raw, unparsed request body to verify the signature.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/payments/webhook
 *
 * Stripe webhook endpoint. Verifies the signature, then fulfills the
 * subscription on `checkout.session.completed` and marks expired sessions.
 */
export async function POST(request: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('[STRIPE WEBHOOK] STRIPE_WEBHOOK_SECRET manquant');
    return NextResponse.json({ error: 'Webhook non configuré' }, { status: 500 });
  }

  const signature = request.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Signature manquante' }, { status: 400 });
  }

  const rawBody = await request.text();

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err: any) {
    console.error('[STRIPE WEBHOOK] Signature verification failed:', err.message);
    return NextResponse.json({ error: 'Signature invalide' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        const externalReference =
          session.metadata?.external_reference || session.client_reference_id;

        if (session.payment_status === 'paid' && externalReference) {
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id ?? null;

          await fulfillSubscriptionPayment({
            externalReference,
            stripePaymentIntentId: paymentIntentId,
            token: session.metadata?.token ?? null,
          });
        }
        break;
      }

      case 'checkout.session.expired': {
        const session = event.data.object as Stripe.Checkout.Session;
        const externalReference =
          session.metadata?.external_reference || session.client_reference_id;

        if (externalReference) {
          await supabaseAdmin
            .from('subscription_payments')
            .update({ status: 'expired' })
            .eq('external_reference', externalReference)
            .neq('status', 'completed');
        }
        break;
      }

      default:
        // Unhandled event types are acknowledged without action.
        break;
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('[STRIPE WEBHOOK] Handler error:', error);
    return NextResponse.json({ error: 'Erreur traitement webhook' }, { status: 500 });
  }
}
