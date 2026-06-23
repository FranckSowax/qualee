import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { validatePaymentToken } from '@/lib/payments/tokens';
import { getStripe, mapSessionStatus } from '@/lib/payments/stripe';
import { fulfillSubscriptionPayment } from '@/lib/payments/fulfillment';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

/**
 * GET /api/payments/status?external_reference=...&token=...
 *
 * Checks the Stripe Checkout session status and activates the subscription on
 * completion. Acts as a fallback to the webhook for prompt UI confirmation.
 */
export async function GET(request: NextRequest) {
  try {
    const externalReference = request.nextUrl.searchParams.get('external_reference');
    const token = request.nextUrl.searchParams.get('token');

    if (!externalReference || !token) {
      return NextResponse.json({ error: 'Paramètres manquants' }, { status: 400 });
    }

    // Validate token
    const tokenData = await validatePaymentToken(token);
    if (!tokenData) {
      return NextResponse.json({ error: 'Token invalide ou expiré' }, { status: 403 });
    }

    // Check payment exists for this merchant
    const { data: payment } = await supabaseAdmin
      .from('subscription_payments')
      .select('id, merchant_id, tier, status, stripe_session_id')
      .eq('external_reference', externalReference)
      .eq('merchant_id', tokenData.merchant_id)
      .single();

    if (!payment) {
      return NextResponse.json({ error: 'Paiement introuvable' }, { status: 404 });
    }

    // If already completed, return immediately
    if (payment.status === 'completed') {
      return NextResponse.json({ success: true, status: 'completed' });
    }

    // If already terminal, return immediately
    if (['failed', 'cancelled', 'expired'].includes(payment.status)) {
      return NextResponse.json({ success: true, status: payment.status });
    }

    if (!payment.stripe_session_id) {
      return NextResponse.json({ success: true, status: 'pending' });
    }

    // Retrieve the Checkout session from Stripe
    const session = await getStripe().checkout.sessions.retrieve(payment.stripe_session_id);
    const mappedStatus = mapSessionStatus(session);

    if (mappedStatus === 'completed') {
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id ?? null;

      const result = await fulfillSubscriptionPayment({
        externalReference,
        stripePaymentIntentId: paymentIntentId,
        token,
      });

      return NextResponse.json({
        success: true,
        status: 'completed',
        credits_added: result.creditsAdded,
      });
    }

    // Update payment status if it changed (e.g. expired)
    if (mappedStatus !== payment.status) {
      await supabaseAdmin
        .from('subscription_payments')
        .update({ status: mappedStatus })
        .eq('id', payment.id);
    }

    return NextResponse.json({ success: true, status: mappedStatus });
  } catch (error: any) {
    console.error('[PAYMENT STATUS] Error:', error);
    return NextResponse.json({ error: error.message || 'Erreur serveur' }, { status: 500 });
  }
}
