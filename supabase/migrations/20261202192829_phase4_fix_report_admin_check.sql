/*
# Phase 4 Fix — Financial report admin check uses profiles.user_id

## 1. Plain-English explanation

`get_admin_financial_report()` compared the caller's auth identity to
`profiles.id` instead of `profiles.user_id`, so legitimate administrators were
rejected with NOT_AUTHORIZED (same defect fixed in the payout review functions).

## 2. Changes

- Authorization predicate: `WHERE user_id = v_admin AND is_admin`.

## 3. Important notes

- Report contents unchanged.
*/

CREATE OR REPLACE FUNCTION public.get_admin_financial_report()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_admin uuid := auth.uid();
v_result jsonb;
BEGIN
IF v_admin IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;
IF NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = v_admin AND is_admin) THEN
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
$function$;

REVOKE EXECUTE ON FUNCTION public.get_admin_financial_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_financial_report() TO authenticated;