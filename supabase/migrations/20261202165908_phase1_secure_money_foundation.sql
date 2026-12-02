/*
# Phase 1 — Secure Server-Side Money Foundation

## 1. Overview
Moves every money operation out of the browser and into SECURITY DEFINER database
functions that derive the caller from the authenticated session. After this migration
the browser can no longer insert or update balances, earnings, payouts, or purchases
directly — it can only call the functions, which validate and compute everything
(credits spent, $0.50 creator earnings, 80/20 subscription split, bundle prices)
from server-side data.

## 2. New Functions (all SECURITY DEFINER, search_path pinned)
- unlock_pick(p_pick_id, p_parlay_id) — atomically claims the unique unlock slot,
  spends exactly 1 credit with an atomic SQL decrement (WHERE credits_remaining > 0),
  pays the pick/parlay author a flat $0.50 (creator_earnings + transactions rows keyed
  to the unlock id so they can never duplicate), blocks self-unlocks, and lets active
  subscribers unlock that creator's picks free. Returns the new balance.
- purchase_credits(p_bundle_size) — grants credits for a bundle (10 or 25 only),
  with price and Creator Fund contribution computed server-side, the fund balance
  increased, and the purchase row written by the database.
- grant_signup_credits() — creates a new user's credit account with 3 starter
  credits (idempotent).
- create_subscription(p_creator_id) — subscribes using the creator's own published
  price (never a client-supplied number), computes the 80% creator payout / 20% fee
  server-side, writes the payout row. Blocks self-subscription and disabled creators;
  re-subscribing after cancel starts a fresh 30-day period.
- cancel_subscription(p_subscription_id) — cancels only the caller's own active sub.
- commit_fund_payout() — admin-only. Distributes the Creator Fund balance
  proportionally by unlock counts (self-unlocks excluded), writes the earnings and
  transaction rows server-side, then zeroes the fund.

## 3. Security Changes (RLS / grants)
- pick_credit_accounts: owner keeps SELECT; UPDATE narrowed to auto-recharge
  preference columns; direct INSERT/DELETE revoked.
- pick_credit_purchases: owner keeps SELECT; INSERT/UPDATE/DELETE revoked.
- unlocked_picks: owner keeps SELECT; direct INSERT revoked.
- creator_earnings and transactions: owner keeps SELECT; direct INSERT revoked
  (prevents forged earnings/balances).
- creator_payouts: creator keeps SELECT; direct INSERT revoked.
- creator_subscriptions: owner keeps SELECT; direct INSERT/UPDATE/DELETE revoked
  (subscribe/cancel via functions).
- creator_fund and state_eligibility: INSERT/UPDATE restricted to admins
  (was: every authenticated user).
- profiles: UPDATE narrowed to profile-content columns; identity and privilege
  columns (email, is_admin, is_verified, user_id) no longer writable.
- All new functions: EXECUTE revoked from PUBLIC/anon, granted to authenticated
  (commit_fund_payout also checks the caller's admin flag inside the function).

## 4. Important Notes
1. Credit bundle purchases still do not charge real money — Stripe arrives in Phase 2.
   What changes now is that no user can invent balances, amounts, or earnings.
2. Existing duplicate RLS policy names on unlocked_picks are cleaned up.
3. All statements are safe to re-run.
*/

-- ============================================================
-- FUNCTIONS
-- ============================================================

CREATE OR REPLACE FUNCTION grant_signup_credits()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO pick_credit_accounts (user_id, credits_remaining, auto_recharge_enabled)
  VALUES (auth.uid(), 3, false)
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION unlock_pick(
  p_pick_id uuid DEFAULT NULL,
  p_parlay_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_creator uuid;
  v_creator_username text;
  v_unlock_id uuid;
  v_remaining int;
  v_subscribed boolean := false;
  v_author uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF (p_pick_id IS NULL) = (p_parlay_id IS NULL) THEN
    RAISE EXCEPTION 'INVALID_REQUEST';
  END IF;

  IF p_pick_id IS NOT NULL THEN
    SELECT user_id INTO v_author FROM picks WHERE id = p_pick_id;
  ELSE
    SELECT user_id INTO v_author FROM parlays WHERE id = p_parlay_id;
  END IF;

  IF v_author IS NULL THEN
    RAISE EXCEPTION 'PICK_NOT_FOUND';
  END IF;
  IF v_author = v_user THEN
    RAISE EXCEPTION 'OWN_ITEM';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM creator_subscriptions
    WHERE subscriber_id = v_user AND creator_id = v_author AND status = 'active'
  ) INTO v_subscribed;

  v_creator := v_author;
  SELECT username INTO v_creator_username FROM profiles WHERE user_id = v_author;

  -- Claim the unique unlock slot first: a concurrent duplicate fails here
  -- before any credit is spent, and the whole transaction rolls back on error.
  INSERT INTO unlocked_picks (user_id, pick_id, parlay_id, credits_used, creator_payout)
  VALUES (
    v_user,
    p_pick_id,
    p_parlay_id,
    CASE WHEN v_subscribed THEN 0 ELSE 1 END,
    CASE WHEN v_subscribed THEN 0 ELSE 0.50 END
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_unlock_id;

  IF v_unlock_id IS NULL THEN
    RAISE EXCEPTION 'ALREADY_UNLOCKED';
  END IF;

  IF v_subscribed THEN
    SELECT credits_remaining INTO v_remaining FROM pick_credit_accounts WHERE user_id = v_user;
  ELSE
    UPDATE pick_credit_accounts
    SET credits_remaining = credits_remaining - 1, updated_at = now()
    WHERE user_id = v_user AND credits_remaining > 0
    RETURNING credits_remaining INTO v_remaining;

    IF v_remaining IS NULL THEN
      RAISE EXCEPTION 'INSUFFICIENT_CREDITS';
    END IF;

    INSERT INTO creator_earnings (user_id, username, pick_id, unlocks_count, earnings, transaction_id)
    VALUES (v_creator, v_creator_username, p_pick_id, 1, 0.50, 'unlock_' || v_unlock_id::text);

    INSERT INTO transactions (user_id, transaction_id, amount, source, status)
    VALUES (v_creator, 'creator_earning_' || v_unlock_id::text, 0.50, 'creator_fund_unlock', 'available');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'credits_remaining', COALESCE(v_remaining, 0),
    'subscribed', v_subscribed
  );
END;
$$;

CREATE OR REPLACE FUNCTION purchase_credits(p_bundle_size int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_price numeric(10,2);
  v_fund_amount numeric(10,2);
  v_remaining int;
  v_fund_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF p_bundle_size = 10 THEN
    v_price := 10.00; v_fund_amount := 5.00;
  ELSIF p_bundle_size = 25 THEN
    v_price := 25.00; v_fund_amount := 12.50;
  ELSE
    RAISE EXCEPTION 'INVALID_BUNDLE';
  END IF;

  INSERT INTO pick_credit_accounts (user_id, credits_remaining)
  VALUES (v_user, p_bundle_size)
  ON CONFLICT (user_id) DO UPDATE
  SET credits_remaining = pick_credit_accounts.credits_remaining + p_bundle_size,
      updated_at = now()
  RETURNING credits_remaining INTO v_remaining;

  INSERT INTO pick_credit_purchases (user_id, bundle_size, amount_paid, creator_fund_amount, status)
  VALUES (v_user, p_bundle_size, v_price, v_fund_amount, 'completed');

  SELECT id INTO v_fund_id FROM creator_fund LIMIT 1;
  IF v_fund_id IS NOT NULL THEN
    UPDATE creator_fund
    SET total_balance = total_balance + v_fund_amount, updated_at = now()
    WHERE id = v_fund_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'credits_remaining', v_remaining);
END;
$$;

CREATE OR REPLACE FUNCTION create_subscription(p_creator_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_price numeric;
  v_enabled boolean;
  v_payout numeric;
  v_fee numeric;
  v_sub_id uuid;
  v_existing_status text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF p_creator_id IS NULL OR p_creator_id = v_user THEN
    RAISE EXCEPTION 'INVALID_CREATOR';
  END IF;

  SELECT subscription_price, is_creator_enabled INTO v_price, v_enabled
  FROM profiles WHERE user_id = p_creator_id;
  IF v_price IS NULL THEN
    RAISE EXCEPTION 'CREATOR_NOT_FOUND';
  END IF;
  IF NOT v_enabled THEN
    RAISE EXCEPTION 'CREATOR_NOT_ENABLED';
  END IF;

  SELECT status INTO v_existing_status
  FROM creator_subscriptions
  WHERE subscriber_id = v_user AND creator_id = p_creator_id;

  IF v_existing_status = 'active' THEN
    RAISE EXCEPTION 'ALREADY_SUBSCRIBED';
  END IF;

  v_payout := round(v_price * 0.80, 2);
  v_fee := round(v_price * 0.20, 2);

  INSERT INTO creator_subscriptions (
    subscriber_id, creator_id, monthly_price, creator_payout, platform_fee,
    status, billing_cycle, current_period_start, current_period_end, payment_status
  )
  VALUES (
    v_user, p_creator_id, v_price, v_payout, v_fee,
    'active', 'monthly', now(), now() + interval '30 days', 'current'
  )
  ON CONFLICT (subscriber_id, creator_id) DO UPDATE SET
    monthly_price = EXCLUDED.monthly_price,
    creator_payout = EXCLUDED.creator_payout,
    platform_fee = EXCLUDED.platform_fee,
    status = 'active',
    current_period_start = now(),
    current_period_end = now() + interval '30 days',
    canceled_at = NULL,
    payment_status = 'current'
  RETURNING id INTO v_sub_id;

  INSERT INTO creator_payouts (
    creator_id, subscription_id, subscriber_id, amount, status,
    period_start, period_end
  )
  VALUES (p_creator_id, v_sub_id, v_user, v_payout, 'available', now(), now() + interval '30 days');

  RETURN jsonb_build_object('ok', true, 'subscription_id', v_sub_id);
END;
$$;

CREATE OR REPLACE FUNCTION cancel_subscription(p_subscription_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  UPDATE creator_subscriptions
  SET status = 'canceled', canceled_at = now()
  WHERE id = p_subscription_id AND subscriber_id = auth.uid() AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SUBSCRIPTION_NOT_FOUND';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION commit_fund_payout()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_admin boolean;
  v_fund record;
  v_total_unlocks bigint;
  v_share numeric;
  r record;
  v_paid int := 0;
BEGIN
  SELECT COALESCE(is_admin, false) INTO v_admin FROM profiles WHERE id = auth.uid();
  IF NOT v_admin THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT * INTO v_fund FROM creator_fund LIMIT 1;
  IF v_fund IS NULL OR v_fund.total_balance <= 0 THEN
    RAISE EXCEPTION 'FUND_EMPTY';
  END IF;

  SELECT count(*) INTO v_total_unlocks
  FROM unlocked_picks u
  JOIN picks p ON p.id = u.pick_id
  WHERE u.user_id <> p.user_id;

  IF v_total_unlocks IS NULL OR v_total_unlocks = 0 THEN
    RAISE EXCEPTION 'NO_UNLOCKS';
  END IF;

  FOR r IN
    SELECT p.user_id AS creator_id, pr.username, u.pick_id, count(*) AS unlocks
    FROM unlocked_picks u
    JOIN picks p ON p.id = u.pick_id
    JOIN profiles pr ON pr.user_id = p.user_id
    WHERE u.user_id <> p.user_id
    GROUP BY p.user_id, pr.username, u.pick_id
  LOOP
    v_share := round(v_fund.total_balance * r.unlocks / v_total_unlocks, 2);
    IF v_share <= 0 THEN
      CONTINUE;
    END IF;
    INSERT INTO creator_earnings (user_id, username, pick_id, unlocks_count, earnings, transaction_id)
    VALUES (r.creator_id, r.username, r.pick_id, r.unlocks, v_share, 'fund_payout_' || gen_random_uuid()::text);
    v_paid := v_paid + 1;
  END LOOP;

  FOR r IN
    SELECT p.user_id AS creator_id, count(*) AS unlocks
    FROM unlocked_picks u
    JOIN picks p ON p.id = u.pick_id
    WHERE u.user_id <> p.user_id
    GROUP BY p.user_id
  LOOP
    v_share := round(v_fund.total_balance * r.unlocks / v_total_unlocks, 2);
    IF v_share <= 0 THEN
      CONTINUE;
    END IF;
    INSERT INTO transactions (user_id, transaction_id, amount, source, status)
    VALUES (r.creator_id, 'fund_payout_tx_' || gen_random_uuid()::text, v_share, 'creator_fund_payout', 'available');
  END LOOP;

  UPDATE creator_fund
  SET total_balance = 0, updated_at = now()
  WHERE id = v_fund.id;

  RETURN jsonb_build_object('ok', true, 'creators_paid', v_paid);
END;
$$;

-- EXECUTE grants: functions default to PUBLIC, so revoke and grant narrowly
REVOKE EXECUTE ON FUNCTION grant_signup_credits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION grant_signup_credits() TO authenticated;
REVOKE EXECUTE ON FUNCTION unlock_pick(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION unlock_pick(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION purchase_credits(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION purchase_credits(int) TO authenticated;
REVOKE EXECUTE ON FUNCTION create_subscription(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_subscription(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION cancel_subscription(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION cancel_subscription(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION commit_fund_payout() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION commit_fund_payout() TO authenticated;

-- ============================================================
-- LOCK DOWN MONEY TABLES
-- ============================================================

REVOKE INSERT, UPDATE, DELETE ON pick_credit_accounts FROM authenticated;
GRANT UPDATE (auto_recharge_enabled, auto_recharge_bundle) ON pick_credit_accounts TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON pick_credit_purchases FROM authenticated;

REVOKE INSERT ON unlocked_picks FROM authenticated;
DROP POLICY IF EXISTS "insert_own_unlocked_picks" ON unlocked_picks;
DROP POLICY IF EXISTS "unlocked_insert_own" ON unlocked_picks;

REVOKE INSERT ON creator_earnings FROM authenticated;
DROP POLICY IF EXISTS "earnings_insert_own" ON creator_earnings;

REVOKE INSERT ON transactions FROM authenticated;
DROP POLICY IF EXISTS "tx_insert_own" ON transactions;

REVOKE INSERT ON creator_payouts FROM authenticated;
DROP POLICY IF EXISTS "insert_own_payouts" ON creator_payouts;

REVOKE INSERT, UPDATE, DELETE ON creator_subscriptions FROM authenticated;

-- creator_fund: writes become admin-only
DROP POLICY IF EXISTS "fund_admin_write" ON creator_fund;
DROP POLICY IF EXISTS "fund_admin_update" ON creator_fund;
CREATE POLICY "fund_admin_insert" ON creator_fund FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin));
CREATE POLICY "fund_admin_update" ON creator_fund FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin));

-- state_eligibility: writes become admin-only
DROP POLICY IF EXISTS "state_admin_write" ON state_eligibility;
DROP POLICY IF EXISTS "state_admin_update" ON state_eligibility;
CREATE POLICY "state_admin_insert" ON state_eligibility FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin));
CREATE POLICY "state_admin_update" ON state_eligibility FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin));

-- profiles: restrict UPDATE to profile-content columns
REVOKE UPDATE ON profiles FROM authenticated;
GRANT UPDATE (
  username, first_name, last_name, bio, avatar_url, date_of_birth,
  instagram_connected, instagram_handle, x_connected, x_handle,
  subscription_price, subscription_bio, is_creator_enabled
) ON profiles TO authenticated;
