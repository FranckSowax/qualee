-- ============================================================================
-- Migration 022: Switch subscription payments to Stripe
-- Replaces the E-Billing columns with Stripe identifiers.
-- ============================================================================

-- ─── Add Stripe identifiers ────────────────────────────────────────────────
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS stripe_session_id TEXT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT;

CREATE INDEX IF NOT EXISTS idx_subscription_payments_stripe_session_id
  ON subscription_payments (stripe_session_id);

-- ─── Drop legacy E-Billing columns ─────────────────────────────────────────
ALTER TABLE subscription_payments DROP COLUMN IF EXISTS ebilling_bill_id;
ALTER TABLE subscription_payments DROP COLUMN IF EXISTS mysql_init_id;
