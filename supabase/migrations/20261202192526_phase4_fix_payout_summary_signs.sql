/*
# Phase 4 Fix — Payout summary sign convention

## 1. Plain-English explanation

A Phase 4 test run found two display bugs in `get_payout_summary()`:

1. `reserved` was reported as a NEGATIVE number (e.g. -27.52) because it summed
   the raw ledger amounts, and reservation rows are stored negative (money
   leaving the available pool). The wallet shows "Reserved" as a positive
   amount, so it displayed -27.52.
2. `eligible` compared the reserved amount (negative) against the minimum,
   so a creator with plenty of available balance was shown as not eligible.

## 2. Changes

- `reserved` now returns the ABSOLUTE value of reserved withdrawal rows.
- `eligible` now uses `available >= 25.00 AND active_request_id IS NULL`
  (available is computed from positive 'available' rows only, unchanged).

## 3. Important notes

- No schema or data changes; a single function replacement.
- Signatures and keys of the returned JSON are unchanged, so the wallet UI
  needs no modification.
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
BEGIN
IF v_user IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;

SELECT jsonb_build_object(
'lifetime_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions
WHERE user_id = v_user AND source IN ('creator_fund_unlock','creator_subscription','creator_fund_payout')),
'available', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND status = 'available'),
'reserved', ABS((SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND status = 'reserved' AND source = 'withdrawal_request')),
'withdrawn', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'withdrawal_request' AND status = 'paid'),
'unlock_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'creator_fund_unlock'),
'subscription_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'creator_subscription'),
'fund_payout_earnings', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'creator_fund_payout'),
'min_withdrawal', 25.00,
'active_request_id', (SELECT id FROM payout_requests WHERE creator_id = v_user AND status IN ('pending','approved','processing') LIMIT 1),
'connect_account_id', (SELECT stripe_account_id FROM stripe_connect_accounts WHERE user_id = v_user),
'payouts_enabled', (SELECT payouts_enabled FROM stripe_connect_accounts WHERE user_id = v_user)
)
INTO v_result;

v_result := jsonb_set(v_result, '{eligible}',
to_jsonb((v_result->>'available')::numeric >= 25.00 AND v_result->'active_request_id' IS NULL));
RETURN v_result;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_payout_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payout_summary() TO authenticated;