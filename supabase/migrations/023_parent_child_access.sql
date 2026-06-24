-- ============================================================================
-- Migration 023: Headquarters (parent) access to child establishments' data
--
-- A child establishment is a `merchants` row with parent_merchant_id = <HQ id>.
-- These policies are ADDITIVE: PostgreSQL combines permissive policies with OR,
-- so the existing "owner" policies (merchant_id = auth.uid()) keep working and
-- we simply grant the parent access to its children's rows on top.
-- ============================================================================

-- ─── merchants: parent can see & update its child establishment rows ───────
DROP POLICY IF EXISTS "Parent can view child merchants" ON merchants;
CREATE POLICY "Parent can view child merchants" ON merchants
  FOR SELECT USING (parent_merchant_id = auth.uid());

DROP POLICY IF EXISTS "Parent can update child merchants" ON merchants;
CREATE POLICY "Parent can update child merchants" ON merchants
  FOR UPDATE USING (parent_merchant_id = auth.uid());

-- ─── Operational data tables: full access to children's rows ───────────────
-- Applied only to tables that actually exist and carry a merchant_id column,
-- so the migration is safe against schema drift between environments.
DO $$
DECLARE
  t text;
  data_tables text[] := ARRAY[
    'prizes', 'spins', 'coupons', 'feedback', 'qr_codes', 'qr_orders',
    'loyalty_clients', 'loyalty_rewards', 'points_transactions', 'redeemed_rewards',
    'notifications', 'whatsapp_campaigns', 'whatsapp_campaign_messages', 'whatsapp_templates'
  ];
BEGIN
  FOREACH t IN ARRAY data_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'merchant_id'
    ) THEN
      EXECUTE format('DROP POLICY IF EXISTS "Parent manages child %1$s" ON public.%1$I', t);
      EXECUTE format(
        'CREATE POLICY "Parent manages child %1$s" ON public.%1$I FOR ALL '
        'USING (merchant_id IN (SELECT id FROM merchants WHERE parent_merchant_id = auth.uid())) '
        'WITH CHECK (merchant_id IN (SELECT id FROM merchants WHERE parent_merchant_id = auth.uid()))',
        t
      );
    END IF;
  END LOOP;
END $$;
