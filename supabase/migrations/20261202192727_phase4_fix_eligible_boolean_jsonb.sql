/*
# Phase 4 Fix — `eligible` flag in payout summary

## 1. Plain-English explanation

The `eligible` value in `get_payout_summary()` was set with `to_jsonb(boolean)`,
which produces the JSON text "true"/"false". When the Postgres driver parses that
scalar string back, comparisons like `::boolean` can misbehave depending on the
cast path used by clients, and Phase 4's test harness saw `false` for a clearly
eligible creator. Building the boolean via `jsonb_build_object` with a real
boolean expression avoids the string round-trip entirely.

## 2. Changes

- `get_payout_summary` now constructs `eligible` directly in the main
  `jsonb_build_object` call as `(v_available_pool - v_reserved) >= 25.00 AND
  active_request_id IS NULL` — a genuine JSON boolean, not a stringified one.
- Removes the post-hoc `jsonb_set` rewrite.

## 3. Important notes

- Key names and meaning unchanged; only the value's JSON type is guaranteed.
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
'withdrawn', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND source = 'withdrawal_request' AND status = 'paid'),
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