/*
# Phase 4 Fix — "Withdrawn" total must be a positive amount

## 1. Plain-English explanation

Settled withdrawal rows are stored as negative ledger entries (money that left
the available pool). The `withdrawn` figure in `get_payout_summary()` summed
those raw amounts, so a creator who had been paid $27.52 saw "Withdrawn:
-$27.52". The total must display as a positive amount.

## 2. Changes

- `withdrawn` now returns the ABSOLUTE value of the sum of 'paid' withdrawal
  rows.

## 3. Important notes

- Ledger conventions unchanged; only the reported figure is normalized.
- Also guarantees `eligible` is a real JSON boolean.
*/

CREATE OR REPLACE FUNCTION public.get_payout_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_user uuid := auth.uid();
v_result jsonb;
v_available_pool numeric;
v_reserved numeric;
BEGIN
IF v_user IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;

SELECT
  COALESCE(sum(amount) FILTER (WHERE status = 'available'), 0),
  ABS(COALESCE(sum(amount) FILTER (WHERE status = 'reserved' AND source = 'withdrawal_request'), 0))
INTO v_available_pool, v_reserved
FROM transactions
WHERE user_id = v_user;

SELECT jsonb_build_object(
'lifetime_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions
WHERE user_id = v_user AND source IN ('creator_fund_unlock','creator_subscription','creator_fund_payout')),
'available', v_available_pool - v_reserved,
'reserved', v_reserved,
'withdrawn', ABS((SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'withdrawal_request' AND status = 'paid')),
'unlock_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'creator_fund_unlock'),
'subscription_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'creator_subscription'),
'fund_payout_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'creator_fund_payout'),
'min_withdrawal', 25.00,
'active_request_id', (SELECT id FROM payout_requests WHERE creator_id = v_user AND status IN ('pending','approved','processing') LIMIT 1),
'connect_account_id', (SELECT stripe_account_id FROM stripe_connect_accounts WHERE user_id = v_user),
'payouts_enabled', (SELECT payouts_enabled FROM stripe_connect_accounts WHERE user_id = v_user),
'eligible', ((v_available_pool - v_reserved) >= 25.00 AND (SELECT NOT EXISTS (
  SELECT 1 FROM payout_requests WHERE creator_id = v_user AND status IN ('pending','approved','processing'))))
)
INTO v_result;

RETURN v_result;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_payout_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payout_summary() TO authenticated;