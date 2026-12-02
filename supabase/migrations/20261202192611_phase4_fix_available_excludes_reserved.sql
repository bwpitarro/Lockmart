/*
# Phase 4 Fix — Available balance must exclude reserved funds

## 1. Plain-English explanation

A Phase 4 test caught a real double-spend bug in the withdrawal balance math.

Reserving a withdrawal inserts a NEGATIVE row with status 'reserved'. The
"available" calculation summed only rows with status 'available' — so after a
creator reserved $27.52 of a $27.52 balance, "available" still reported $27.52.
The reserved money was double-counted: a second withdrawal request could pass
the balance check against funds already promised to the first request.

## 2. Changes

- `request_payout`: the balance check now uses
  `sum(amount) FILTER (WHERE status = 'available') + sum(amount) FILTER (WHERE status = 'reserved')`
  — i.e. net spendable = available pool minus everything already reserved.
- `get_payout_summary`: 'available' now reports the same net spendable figure
  (so the wallet can never show reserved money as withdrawable), and 'eligible'
  is derived from it. 'reserved' keeps reporting the absolute reserved amount.

## 3. Important notes

- No schema change; two function replacements.
- Ledger row conventions are unchanged (earnings 'available', reservations
  negative 'reserved', payouts 'paid', releases 'reversed').
*/

CREATE OR REPLACE FUNCTION public.request_payout(p_amount numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_user uuid := auth.uid();
v_available numeric;
v_amount numeric(10,2);
v_request_id uuid;
BEGIN
IF v_user IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;

v_amount := round(p_amount, 2);
IF v_amount IS NULL OR v_amount <> p_amount OR v_amount <= 0 THEN
RAISE EXCEPTION 'INVALID_AMOUNT';
END IF;
IF v_amount < 25.00 THEN
RAISE EXCEPTION 'BELOW_MINIMUM';
END IF;

-- Serialise concurrent requests per creator so two simultaneous calls
-- can never both pass the balance check against the same funds.
PERFORM pg_advisory_xact_lock(hashtextextended('payout_' || v_user::text, 0));

IF EXISTS (SELECT 1 FROM payout_requests WHERE creator_id = v_user AND status IN ('pending','approved','processing')) THEN
RAISE EXCEPTION 'REQUEST_ALREADY_ACTIVE';
END IF;

-- Net spendable: the available pool minus everything already reserved.
-- Reservation rows are negative, so adding them reduces spendable funds.
SELECT
  COALESCE(sum(amount) FILTER (WHERE status = 'available'), 0)
  + COALESCE(sum(amount) FILTER (WHERE status = 'reserved'), 0)
INTO v_available
FROM transactions
WHERE user_id = v_user;

IF v_amount > v_available THEN
RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
END IF;

INSERT INTO payout_requests (creator_id, amount, status)
VALUES (v_user, v_amount, 'pending')
RETURNING id INTO v_request_id;

-- Reserve the funds in the ledger (immutable earning rows untouched).
INSERT INTO transactions (user_id, transaction_id, amount, source, status)
VALUES (v_user, 'wd_' || v_request_id::text, -v_amount, 'withdrawal_request', 'reserved');

INSERT INTO payout_request_events (request_id, actor_id, action)
VALUES (v_request_id, v_user, 'requested');

RETURN jsonb_build_object('ok', true, 'request_id', v_request_id, 'amount', v_amount);
END;
$function$;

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
'payouts_enabled', (SELECT payouts_enabled FROM stripe_connect_accounts WHERE user_id = v_user)
)
INTO v_result;

v_result := jsonb_set(v_result, '{eligible}',
to_jsonb((v_result->>'available')::numeric >= 25.00 AND v_result->'active_request_id' IS NULL));
RETURN v_result;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.request_payout(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_payout(numeric) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_payout_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payout_summary() TO authenticated;