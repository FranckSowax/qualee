import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { validatePaymentToken } from '@/lib/payments/tokens';
import { getPlan } from '@/lib/payments/plans';
import { generateExternalReference, createCheckoutSession } from '@/lib/payments/stripe';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const APP_URL = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://qualee.app';

/**
 * POST /api/payments/initiate
 *
 * Creates a Stripe Checkout Session for a subscription payment and returns the
 * hosted checkout URL. Fulfillment happens later via the webhook / status poll.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { token, tier } = body;

    if (!token || !tier) {
      return NextResponse.json({ error: 'Token et plan requis' }, { status: 400 });
    }

    // 1. Validate token
    const tokenData = await validatePaymentToken(token);
    if (!tokenData) {
      return NextResponse.json({ error: 'Lien de paiement invalide ou expiré' }, { status: 403 });
    }

    // 2. Validate plan
    const plan = getPlan(tier);
    if (!plan) {
      return NextResponse.json({ error: `Plan "${tier}" invalide` }, { status: 400 });
    }
    if (plan.price_eur <= 0) {
      return NextResponse.json({ error: `Le plan "${tier}" n'est pas payable en ligne` }, { status: 400 });
    }

    // 3. Get merchant info
    const { data: merchant, error: merchantError } = await supabaseAdmin
      .from('merchants')
      .select('email, business_name')
      .eq('id', tokenData.merchant_id)
      .single();

    if (merchantError) {
      console.error('[PAYMENT] Merchant fetch error:', merchantError);
      return NextResponse.json({ error: 'Marchand introuvable' }, { status: 404 });
    }

    const externalReference = generateExternalReference();
    const email = tokenData.email || merchant?.email || '';
    const description = `Abonnement Qualee ${plan.name}`;
    const paymentType = tokenData.purpose === 'renewal_payment' ? 'renewal' : 'new';

    console.log('[PAYMENT] Initiating Stripe checkout:', { tier, amount: plan.price_eur, externalReference });

    // 4. Create Stripe Checkout Session
    let session;
    try {
      session = await createCheckoutSession({
        amountEur: plan.price_eur,
        productName: description,
        email,
        externalReference,
        successUrl: `${APP_URL}/subscribe/${token}/confirmation?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${APP_URL}/subscribe/${token}`,
        metadata: {
          merchant_id: tokenData.merchant_id,
          tier,
          external_reference: externalReference,
          token,
          payment_type: paymentType,
        },
      });
    } catch (stripeError: any) {
      console.error('[PAYMENT] Stripe session error:', stripeError);
      return NextResponse.json(
        { error: 'Impossible de créer la session de paiement. Réessayez.' },
        { status: 502 }
      );
    }

    if (!session.url) {
      return NextResponse.json({ error: 'Session de paiement invalide' }, { status: 502 });
    }

    // 5. Save payment record
    const { data: payment, error: paymentError } = await supabaseAdmin
      .from('subscription_payments')
      .insert({
        merchant_id: tokenData.merchant_id,
        tier,
        amount_eur: plan.price_eur,
        payment_type: paymentType,
        external_reference: externalReference,
        stripe_session_id: session.id,
        status: 'pending',
      })
      .select('id')
      .single();

    if (paymentError) {
      console.error('[PAYMENT] Insert error:', paymentError);
      return NextResponse.json({ error: 'Erreur enregistrement paiement' }, { status: 500 });
    }

    // 6. Return Stripe Checkout URL
    return NextResponse.json({
      success: true,
      checkout_url: session.url,
      external_reference: externalReference,
      payment_id: payment.id,
    });
  } catch (error: any) {
    console.error('[PAYMENT INITIATE] Unhandled error:', error.message, error.stack);
    return NextResponse.json({ error: error.message || 'Erreur serveur' }, { status: 500 });
  }
}
