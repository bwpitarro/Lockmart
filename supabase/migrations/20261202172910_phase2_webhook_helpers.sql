/*
# Phase 2 — Server-side helpers used by the Stripe webhook

## 1. Overview
Two SECURITY DEFINER helpers the webhook needs to complete a verified payment:
- grant_credits_admin(user_id, bundle_size) — atomically adds credits for the given
  user and records the purchase + Creator Fund contribution in one call. Bundle size
  must be 10 or 25; price and fund amounts are derived server-side. Idempotency comes
  from the webhook's stripe_events claim plus the payments row update.
- add_fund_contribution(amount) — adds the given amount to the single Creator Fund
  row (no-op if the fund row is missing).

## 2. Security
Both are service-role only (EXECUTE revoked from PUBLIC/anon).
No existing functions or policies are modified.
*/

CREATE OR REPLACE FUNCTION grant_credits_admin(
  p_user_id uuid,
  p_bundle_size int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_price numeric(10,2);
  v_fund numeric(10,2);
  v_remaining int;
  v_fund_id uuid;
BEGIN
  IF p_bundle_size = 10 THEN
    v_price := 10.00; v_fund := 5.00;
  ELSIF p_bundle_size = 25 THEN
    v_price := 25.00; v_fund := 12.50;
  ELSE
    RAISE EXCEPTION 'INVALID_BUNDLE';
  END IF;

  INSERT INTO pick_credit_accounts (user_id, credits_remaining)
  VALUES (p_user_id, p_bundle_size)
  ON CONFLICT (user_id) DO UPDATE
  SET credits_remaining = pick_credit_accounts.credits_remaining + p_bundle_size,
      updated_at = now()
  RETURNING credits_remaining INTO v_remaining;

  INSERT INTO pick_credit_purchases (user_id, bundle_size, amount_paid, creator_fund_amount, status)
  VALUES (p_user_id, p_bundle_size, v_price, v_fund, 'completed');

  SELECT id INTO v_fund_id FROM creator_fund LIMIT 1;
  IF v_fund_id IS NOT NULL THEN
    UPDATE creator_fund
    SET total_balance = total_balance + v_fund, updated_at = now()
    WHERE id = v_fund_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'credits_remaining', v_remaining);
END;
$$;

CREATE OR REPLACE FUNCTION add_fund_contribution(p_amount numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE creator_fund
  SET total_balance = total_balance + p_amount, updated_at = now();
END;
$$;

REVOKE EXECUTE ON FUNCTION grant_credits_admin(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION grant_credits_admin(uuid, int) TO service_role;
REVOKE EXECUTE ON FUNCTION add_fund_contribution(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION add_fund_contribution(numeric) TO service_role;
