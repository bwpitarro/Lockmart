/*
# Phase 4 — Admin financial reporting function

1. Summary
   Single server-side source for the admin financial dashboard's
   reconciliation panel. Every figure is computed from the underlying ledger
   tables (transactions, subscription_period_fees, pick_credit_purchases,
   payment_reversals, creator_fund, payout_requests) so the report always
   reconciles with the books.

2. New function
   - `get_admin_financial_report()` — SECURITY DEFINER, admin-only (checked
     server-side via profiles.is_admin). Returns:
     gross_credit_sales, stripe_fees (actual, from subscription_period_fees),
     net_subscription_revenue, creator_subscription_allocations,
     platform_subscription_revenue, unlock_earnings,
     fund_balance, fund_contributions,
     outstanding_liability (available + reserved earnings owed to creators),
     reserved_withdrawals, paid_withdrawals, failed_or_rejected,
     refund_totals.

3. Security
   - EXECUTE revoked from PUBLIC/anon; granted to authenticated (the function
     itself rejects non-admin callers).
*/

CREATE OR REPLACE FUNCTION get_admin_financial_report()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_admin AND is_admin) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT jsonb_build_object(
    'gross_credit_sales', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status = 'completed'),
    'stripe_fees', (SELECT COALESCE(sum(stripe_fee),0) FROM subscription_period_fees),
    'net_subscription_revenue', (SELECT COALESCE(sum(net),0) FROM subscription_period_fees),
    'creator_subscription_allocations', (SELECT COALESCE(sum(creator_share),0) FROM subscription_period_fees),
    'platform_subscription_revenue', (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees),
    'unlock_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE source = 'creator_fund_unlock'),
    'fund_balance', (SELECT COALESCE(total_balance,0) FROM creator_fund ORDER BY updated_at DESC LIMIT 1),
    'fund_contributions', (SELECT COALESCE(sum(creator_fund_amount),0) FROM pick_credit_purchases),
    'outstanding_liability', (
      SELECT COALESCE(sum(amount),0) FROM transactions
      WHERE source IN ('creator_fund_unlock','creator_subscription','creator_fund_payout')
        AND status IN ('available','reserved')
    ),
    'reserved_withdrawals', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status IN ('pending','approved','processing')),
    'paid_withdrawals', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status = 'paid'),
    'failed_or_rejected', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status IN ('failed','rejected')),
    'refund_totals', (SELECT COALESCE(sum(amount),0) FROM payment_reversals WHERE kind IN ('refund','chargeback'))
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION get_admin_financial_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_admin_financial_report() TO authenticated;