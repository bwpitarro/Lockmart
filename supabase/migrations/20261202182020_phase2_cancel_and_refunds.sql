/*
# Phase 2 Completion — Subscription Cancellation & Credit Refund Policy

## 1. Overview
Completes the two outstanding Phase 2 items without touching the existing checkout,
webhook verification, idempotency, or Phase 1 security model:
1. Stripe-side subscription cancellation (at period end) with database sync.
2. The approved credit refund policy, including per-purchase credit attribution.

## 2. New Tables
- `credit_allocations` — tracks credits per originating purchase: credits_issued,
  credits_spent (FIFO consumption by unlock_pick), credits_removed (by refund), and
  status ('active','depleted','refunded') plus source ('purchase','signup','legacy','admin').
  This lets a refund remove ONLY the unused credits attributable to the refunded purchase.
- `credit_refund_reviews` — one auditable row per Stripe refund: refund amount,
  credits issued/spent/removed, review status ('pending','auto_resolved','reviewed'),
  reason, reviewer, and Stripe payment/refund references. UNIQUE on stripe_refund_id
  makes duplicate refund webhooks impossible to double-process.

## 3. Modified Tables
- `creator_subscriptions`: new column `cancel_scheduled_at` (timestamptz) — set when
  the user cancels and Stripe confirms cancel_at_period_end; cleared on renewal.
- `unlocked_picks`: new column `allocation_id` (uuid) — which credit allocation an
  unlock consumed (null for historical unlocks).

## 4. Modified / New Functions
- `unlock_pick` — now also consumes 1 credit FIFO from the user's oldest active
  allocation and records it on the unlock row. Balance semantics unchanged.
- `grant_signup_credits` — also creates a 'signup' allocation for the 3 starter credits.
- `grant_credits_admin(user_id, bundle_size, payment_intent)` — NEW 3-arg version:
  records the purchase WITH its Stripe payment intent and creates a 'purchase'
  allocation in one atomic call. The old 2-arg version is dropped.
- `process_credit_refund(payment_intent, amount, stripe_refund_id)` — NEW: the refund
  policy engine. Finds the purchase + allocation for the refunded payment, removes only
  the unused credits from the buyer's balance and that allocation, records credits
  already spent, flags the case for admin review when any credits were spent (or when
  credits cannot be attributed), never touches other purchases, never reverses creator
  earnings, and is idempotent on the Stripe refund id. Returns
  'ok' | 'flagged' | 'duplicate' | 'payment_not_found'.
- `get_refund_reviews()` — NEW: admin-only (checked inside) listing of refund review
  cases joined with user, purchase, and payment data.
- `mark_refund_reviewed(review_id)` — NEW: admin-only, marks a case reviewed.
- `record_paid_subscription(...)` — now takes an optional 7th arg `p_period_end`
  (Stripe's real period end) and clears `cancel_scheduled_at` on renewal.
- Backfill: one 'legacy' allocation per existing non-zero balance, so refunds of old
  purchases without attribution are flagged for review instead of guessed.

## 5. Security
- Both new tables: RLS enabled, service_role grants only (no client policies).
- `process_credit_refund`, `grant_credits_admin(3-arg)`: service_role only.
- `get_refund_reviews`, `mark_refund_reviewed`: granted to authenticated; the admin
  flag is verified inside the function from the caller's session (auth.uid()).
- No client gains direct write access to any money table.

## 6. Notes
- Refund of a fully-unused purchase: all credits removed, recorded as 'auto_resolved'.
- Refund of a partially/fully-spent purchase: remaining credits removed, spent count
  recorded, case flagged 'pending' for admin review; unlocks and creator earnings
  are never reversed automatically.
- Cancellation timing lives with Stripe (cancel_at_period_end); the database mirrors
  it via cancel_scheduled_at and the webhooks synchronize status and paid-through date.
*/

-- ============================================================
-- CREDIT ALLOCATION LEDGER
-- ============================================================

CREATE TABLE IF NOT EXISTS credit_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purchase_id uuid REFERENCES pick_credit_purchases(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'purchase' CHECK (source IN ('purchase','signup','legacy','admin')),
  credits_issued int NOT NULL,
  credits_spent int NOT NULL DEFAULT 0,
  credits_removed int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','depleted','refunded')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_credit_allocations_user ON credit_allocations(user_id);
CREATE INDEX IF NOT EXISTS idx_credit_allocations_purchase ON credit_allocations(purchase_id);

ALTER TABLE credit_allocations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON credit_allocations TO service_role;

-- ============================================================
-- ADMIN REFUND REVIEW LEDGER
-- ============================================================

CREATE TABLE IF NOT EXISTS credit_refund_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
  purchase_id uuid REFERENCES pick_credit_purchases(id) ON DELETE SET NULL,
  allocation_id uuid REFERENCES credit_allocations(id) ON DELETE SET NULL,
  user_id uuid,
  stripe_payment_intent text,
  stripe_refund_id text UNIQUE,
  refund_amount numeric(10,2) NOT NULL,
  credits_issued int NOT NULL DEFAULT 0,
  credits_spent int NOT NULL DEFAULT 0,
  credits_removed int NOT NULL DEFAULT 0,
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','auto_resolved','reviewed')),
  review_reason text NOT NULL DEFAULT '',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refund_reviews_status ON credit_refund_reviews(review_status);

ALTER TABLE credit_refund_reviews ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON credit_refund_reviews TO service_role;

-- ============================================================
-- CANCELLATION SCHEDULING + UNLOCK ATTRIBUTION COLUMNS
-- ============================================================

ALTER TABLE creator_subscriptions ADD COLUMN IF NOT EXISTS cancel_scheduled_at timestamptz;
ALTER TABLE unlocked_picks ADD COLUMN IF NOT EXISTS allocation_id uuid REFERENCES credit_allocations(id) ON DELETE SET NULL;

-- ============================================================
-- BACKFILL: legacy allocations for existing pooled balances
-- ============================================================

INSERT INTO credit_allocations (user_id, purchase_id, source, credits_issued, credits_spent)
SELECT a.user_id, NULL, 'legacy', a.credits_remaining, 0
FROM pick_credit_accounts a
WHERE a.credits_remaining > 0
  AND NOT EXISTS (
    SELECT 1 FROM credit_allocations ca
    WHERE ca.user_id = a.user_id AND ca.status = 'active'
  );

-- ============================================================
-- UPDATED PHASE 1 FUNCTIONS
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

  INSERT INTO credit_allocations (user_id, purchase_id, source, credits_issued)
  SELECT auth.uid(), NULL, 'signup', 3
  WHERE EXISTS (SELECT 1 FROM pick_credit_accounts WHERE user_id = auth.uid())
  ON CONFLICT DO NOTHING;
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
  v_alloc_id uuid;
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

    -- FIFO: consume the credit from the user's oldest active allocation so each
    -- unlock is attributable to the purchase it came from (refund correctness).
    UPDATE credit_allocations
    SET credits_spent = credits_spent + 1,
        status = CASE WHEN credits_spent + 1 >= credits_issued THEN 'depleted' ELSE status END
    WHERE id = (
      SELECT ca.id FROM credit_allocations ca
      WHERE ca.user_id = v_user AND ca.status = 'active' AND ca.credits_spent < ca.credits_issued
      ORDER BY ca.created_at, ca.id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id INTO v_alloc_id;

    IF v_alloc_id IS NOT NULL THEN
      UPDATE unlocked_picks SET allocation_id = v_alloc_id WHERE id = v_unlock_id;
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

-- ============================================================
-- WEBHOOK-SIDE HELPERS (service_role only)
-- ============================================================

CREATE OR REPLACE FUNCTION grant_credits_admin(
  p_user_id uuid,
  p_bundle_size int,
  p_payment_intent text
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
  v_purchase_id uuid;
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

  INSERT INTO pick_credit_purchases (user_id, bundle_size, amount_paid, creator_fund_amount, stripe_payment_intent_id, status)
  VALUES (p_user_id, p_bundle_size, v_price, v_fund, p_payment_intent, 'completed')
  RETURNING id INTO v_purchase_id;

  INSERT INTO credit_allocations (user_id, purchase_id, source, credits_issued)
  VALUES (p_user_id, v_purchase_id, 'purchase', p_bundle_size);

  SELECT id INTO v_fund_id FROM creator_fund LIMIT 1;
  IF v_fund_id IS NOT NULL THEN
    UPDATE creator_fund
    SET total_balance = total_balance + v_fund, updated_at = now()
    WHERE id = v_fund_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'credits_remaining', v_remaining, 'purchase_id', v_purchase_id);
END;
$$;

DROP FUNCTION IF EXISTS grant_credits_admin(uuid, int);

CREATE OR REPLACE FUNCTION process_credit_refund(
  p_payment_intent text,
  p_amount numeric,
  p_stripe_refund_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_payment payments%ROWTYPE;
  v_purchase pick_credit_purchases%ROWTYPE;
  v_alloc credit_allocations%ROWTYPE;
  v_balance int;
  v_unused int;
  v_removed int := 0;
  v_review_status text;
  v_reason text;
BEGIN
  -- Duplicate webhook protection: one row per Stripe refund id, ever
  IF EXISTS (SELECT 1 FROM credit_refund_reviews WHERE stripe_refund_id = p_stripe_refund_id) THEN
    RETURN 'duplicate';
  END IF;

  SELECT * INTO v_payment FROM payments
  WHERE stripe_payment_intent_id = p_payment_intent AND kind = 'credits'
  ORDER BY created_at DESC LIMIT 1;

  IF v_payment.id IS NULL THEN
    RETURN 'payment_not_found';
  END IF;

  SELECT * INTO v_purchase FROM pick_credit_purchases
  WHERE stripe_payment_intent_id = p_payment_intent
  ORDER BY created_at DESC LIMIT 1;

  IF v_purchase.id IS NOT NULL THEN
    SELECT * INTO v_alloc FROM credit_allocations
    WHERE purchase_id = v_purchase.id AND source = 'purchase'
    ORDER BY created_at LIMIT 1;
  END IF;

  IF v_purchase.id IS NULL OR v_alloc.id IS NULL THEN
    -- Credits cannot be attributed to this purchase — flag, never guess
    INSERT INTO credit_refund_reviews (
      payment_id, user_id, stripe_payment_intent, stripe_refund_id,
      refund_amount, review_status, review_reason
    ) VALUES (
      v_payment.id, v_payment.user_id, p_payment_intent, p_stripe_refund_id,
      p_amount, 'pending', 'credits_unattributed'
    )
    ON CONFLICT (stripe_refund_id) DO NOTHING;
    RETURN 'flagged';
  END IF;

  v_unused := v_alloc.credits_issued - v_alloc.credits_spent;

  SELECT COALESCE(credits_remaining, 0) INTO v_balance
  FROM pick_credit_accounts WHERE user_id = v_payment.user_id;

  v_removed := LEAST(v_unused, GREATEST(v_balance, 0));

  IF v_removed > 0 THEN
    UPDATE pick_credit_accounts
    SET credits_remaining = credits_remaining - v_removed, updated_at = now()
    WHERE user_id = v_payment.user_id;
  END IF;

  UPDATE credit_allocations
  SET credits_removed = credits_removed + v_removed,
      status = 'refunded'
  WHERE id = v_alloc.id;

  v_review_status := CASE WHEN v_alloc.credits_spent > 0 THEN 'pending' ELSE 'auto_resolved' END;
  v_reason := CASE
    WHEN v_alloc.credits_spent > 0 THEN 'credits_already_spent'
    ELSE 'all_credits_unused'
  END;

  INSERT INTO credit_refund_reviews (
    payment_id, purchase_id, allocation_id, user_id,
    stripe_payment_intent, stripe_refund_id, refund_amount,
    credits_issued, credits_spent, credits_removed,
    review_status, review_reason
  ) VALUES (
    v_payment.id, v_purchase.id, v_alloc.id, v_payment.user_id,
    p_payment_intent, p_stripe_refund_id, p_amount,
    v_alloc.credits_issued, v_alloc.credits_spent, v_removed,
    v_review_status, v_reason
  )
  ON CONFLICT (stripe_refund_id) DO NOTHING;

  RETURN 'ok';
END;
$$;

-- ============================================================
-- ADMIN REVIEW FUNCTIONS (admin checked inside)
-- ============================================================

CREATE OR REPLACE FUNCTION get_refund_reviews()
RETURNS TABLE (
  review_id uuid,
  username text,
  user_email text,
  bundle_size int,
  purchase_date timestamptz,
  payment_amount numeric,
  refund_amount numeric,
  credits_issued int,
  credits_spent int,
  credits_removed int,
  refund_date timestamptz,
  review_status text,
  review_reason text,
  stripe_payment_intent text,
  stripe_refund_id text
)
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  SELECT r.id, pr.username, pr.email, pc.bundle_size, pc.created_at,
         pay.amount, r.refund_amount, r.credits_issued, r.credits_spent, r.credits_removed,
         r.created_at, r.review_status, r.review_reason,
         r.stripe_payment_intent, r.stripe_refund_id
  FROM credit_refund_reviews r
  LEFT JOIN payments pay ON pay.id = r.payment_id
  LEFT JOIN pick_credit_purchases pc ON pc.id = r.purchase_id
  LEFT JOIN profiles pr ON pr.user_id = r.user_id
  WHERE EXISTS (
    SELECT 1 FROM profiles a WHERE a.id = auth.uid() AND a.is_admin
  )
  ORDER BY
    CASE WHEN r.review_status = 'pending' THEN 0 ELSE 1 END,
    r.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION mark_refund_reviewed(p_review_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  UPDATE credit_refund_reviews
  SET review_status = 'reviewed',
      reviewed_by = auth.uid(),
      reviewed_at = now()
  WHERE id = p_review_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REVIEW_NOT_FOUND';
  END IF;
END;
$$;

-- ============================================================
-- SUBSCRIPTION PERIOD END SYNC (real Stripe period end + renewal clears cancel flag)
-- ============================================================

CREATE OR REPLACE FUNCTION record_paid_subscription(
  p_subscriber_id uuid,
  p_creator_id uuid,
  p_gross numeric,
  p_stripe_fee numeric,
  p_invoice_id text,
  p_stripe_subscription_id text,
  p_period_end timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_sub record;
  v_net numeric;
  v_creator_share numeric;
  v_platform_share numeric;
  v_period_end timestamptz;
BEGIN
  -- Idempotency: if this invoice was already recorded, do nothing
  IF EXISTS (SELECT 1 FROM subscription_period_fees WHERE stripe_invoice_id = p_invoice_id) THEN
    RETURN jsonb_build_object('activated', false, 'idempotent', true);
  END IF;

  SELECT * INTO v_sub FROM creator_subscriptions
  WHERE stripe_subscription_id = p_stripe_subscription_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_sub.id IS NULL THEN
    -- Fall back to a pending (incomplete) row created at checkout time
    SELECT * INTO v_sub FROM creator_subscriptions
    WHERE subscriber_id = p_subscriber_id
      AND creator_id = p_creator_id
      AND status = 'incomplete'
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'SUBSCRIPTION_NOT_FOUND';
  END IF;

  v_net := round(p_gross - p_stripe_fee, 2);
  v_creator_share := round(v_net * 0.80, 2);
  v_platform_share := round(v_net - v_creator_share, 2);

  v_period_end := COALESCE(p_period_end, now() + interval '30 days');

  UPDATE creator_subscriptions
  SET status = 'active',
      current_period_start = now(),
      current_period_end = v_period_end,
      canceled_at = NULL,
      cancel_scheduled_at = NULL,
      payment_status = 'current',
      monthly_price = p_gross,
      creator_payout = v_creator_share,
      platform_fee = v_platform_share,
      stripe_subscription_id = COALESCE(p_stripe_subscription_id, stripe_subscription_id)
  WHERE id = v_sub.id;

  INSERT INTO subscription_period_fees (
    subscription_id, stripe_invoice_id, stripe_subscription_id,
    gross, stripe_fee, net, creator_share, platform_share
  ) VALUES (
    v_sub.id, p_invoice_id, p_stripe_subscription_id,
    p_gross, p_stripe_fee, v_net, v_creator_share, v_platform_share
  );

  INSERT INTO creator_payouts (
    creator_id, subscription_id, subscriber_id, amount, status,
    period_start, period_end, stripe_subscription_id
  ) VALUES (
    v_sub.creator_id, v_sub.id, v_sub.subscriber_id, v_creator_share, 'available',
    now(), v_period_end, p_stripe_subscription_id
  );

  INSERT INTO transactions (
    user_id, transaction_id, amount, source, status
  ) VALUES (
    v_sub.creator_id, 'sub_' || p_invoice_id, v_creator_share, 'creator_subscription', 'available'
  );

  RETURN jsonb_build_object(
    'activated', true,
    'idempotent', false,
    'creator_share', v_creator_share,
    'platform_share', v_platform_share,
    'net', v_net
  );
END;
$$;

-- ============================================================
-- GRANTS
-- ============================================================

REVOKE EXECUTE ON FUNCTION grant_signup_credits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION grant_signup_credits() TO authenticated;
REVOKE EXECUTE ON FUNCTION unlock_pick(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION unlock_pick(uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION grant_credits_admin(uuid, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION grant_credits_admin(uuid, int, text) TO service_role;
REVOKE EXECUTE ON FUNCTION process_credit_refund(text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION process_credit_refund(text, numeric, text) TO service_role;

REVOKE EXECUTE ON FUNCTION get_refund_reviews() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_refund_reviews() TO authenticated;
REVOKE EXECUTE ON FUNCTION mark_refund_reviewed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mark_refund_reviewed(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION record_paid_subscription(uuid, uuid, numeric, numeric, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_paid_subscription(uuid, uuid, numeric, numeric, text, text, timestamptz) TO service_role;
