/**
 * Subscription fulfillment — shared by the Stripe webhook and the status poll.
 *
 * Activating a subscription must happen exactly once even if both the webhook
 * and the client-side status poll observe the paid session concurrently. The
 * conditional UPDATE on `status` acts as a lock: only the first caller flips the
 * row to `completed` and therefore only that caller adds the monthly credits.
 */

import { createClient } from '@supabase/supabase-js';
import { getPlanMonthlyCredits } from './plans';
import { markTokenUsed } from './tokens';

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

interface FulfillParams {
  externalReference: string;
  stripePaymentIntentId?: string | null;
  token?: string | null;
}

interface FulfillResult {
  fulfilled: boolean;
  creditsAdded: number;
}

const SUBSCRIPTION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export async function fulfillSubscriptionPayment(params: FulfillParams): Promise<FulfillResult> {
  const supabase = getSupabaseAdmin();

  const { data: payment } = await supabase
    .from('subscription_payments')
    .select('id, merchant_id, tier, status')
    .eq('external_reference', params.externalReference)
    .single();

  if (!payment) return { fulfilled: false, creditsAdded: 0 };
  if (payment.status === 'completed') return { fulfilled: true, creditsAdded: 0 };

  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SUBSCRIPTION_DURATION_MS).toISOString();

  // Atomic claim: flip to completed only if not already completed.
  const { data: claimed } = await supabase
    .from('subscription_payments')
    .update({
      status: 'completed',
      paid_at: now,
      ...(params.stripePaymentIntentId ? { stripe_payment_intent_id: params.stripePaymentIntentId } : {}),
    })
    .eq('id', payment.id)
    .neq('status', 'completed')
    .select('id');

  // Lost the race — another caller already fulfilled this payment.
  if (!claimed || claimed.length === 0) return { fulfilled: true, creditsAdded: 0 };

  const monthlyCredits = getPlanMonthlyCredits(payment.tier);

  const { data: merchant } = await supabase
    .from('merchants')
    .select('campaign_credits')
    .eq('id', payment.merchant_id)
    .single();

  const currentCredits = merchant?.campaign_credits || 0;

  await supabase
    .from('merchants')
    .update({
      subscription_tier: payment.tier,
      subscription_started_at: now,
      subscription_expires_at: expiresAt,
      campaign_credits: currentCredits + monthlyCredits,
    })
    .eq('id', payment.merchant_id);

  if (params.token) await markTokenUsed(params.token);

  return { fulfilled: true, creditsAdded: monthlyCredits };
}
