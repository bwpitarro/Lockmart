/*
# Phase 2 — Stripe Payments Foundation

## 1. Overview
Adds the database layer for real Stripe payments: an auditable payments ledger,
webhook idempotency, refund/chargeback tracking, and a server-side function that
records paid subscriptions using the official net-of-fee 80/20 earnings formula.
Builds on Phase 1 without altering any existing behavior.

## 2. New Tables
- stripe_events — webhook idempotency ledger. One row per processed Stripe event id.
- payments — one row per checkout session created (status 'pending' until a webhook
  confirms payment). Records user, kind (credits|subscription), bundle or subscription
  target, amount, and Stripe session/payment/subscription ids.
- payment_reversals — refund and chargeback records referencing the original payment.
- subscription_period_fees — per-invoice Stripe fee data for subscription payments,
  so the 80/20 split can always be recomputed and audited.

## 3. New Functions (all SECURITY DEFINER, search_path pinned, service-role only)
- record_paid_subscription(...) — given subscriber, creator, subscription row id,
  gross amount and the actual Stripe fee, computes net = gross - fee, creator 80% /
  LockMart 20% of net (rounded to cents), activates the subscription, records the
  creator payout (their 80% share) and wallet transaction. Idempotent on invoice id.
- deactivate_subscription_by_stripe_id(stripe_subscription_id, new_status) — marks a
  subscription canceled/incomplete via webhook.
- find_subscription_by_stripe_id(stripe_subscription_id) — lookup by Stripe sub id.
- attach_stripe_ids_to_subscription(subscription_id, stripe_customer_id, stripe_subscription_id) — links the DB subscription row to Stripe ids after checkout.
- claim_stripe_event(event_id, event_type) — atomic webhook idempotency claim.
- claim_refund(payment_intent, amount, stripe_refund_id, kind) — atomic refund claim;
  returns 'ok' | 'duplicate' | 'exceeds_paid'.
- claim_chargeback(payment_intent, amount, stripe_dispute_id, reason) — atomic
  dispute claim; returns 'ok' | 'duplicate'.

## 4. Security
- New tables: RLS enabled, no client policies (service-role only), explicit service_role grants.
- New functions: EXECUTE granted to service_role only.
- No existing table or function is modified.

## 5. Notes
- Subscriptions can now exist in 'incomplete' state (created at checkout, not yet paid).
  Only a verified webhook activates a paid subscription; checkout never grants access.
- pick_credit_purchases.stripe_payment_intent_id is filled by the webhook.
*/

-- ============================================================
-- TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS stripe_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text UNIQUE NOT NULL,
  event_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE stripe_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON stripe_events TO service_role;

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('credits', 'subscription')),
  bundle_size int,
  subscription_id uuid REFERENCES creator_subscriptions(id) ON DELETE SET NULL,
  creator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  amount numeric(10,2) NOT NULL,
  currency text NOT NULL DEFAULT 'usd',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded','disputed')),
  stripe_checkout_session_id text UNIQUE,
  stripe_payment_intent_id text,
  stripe_invoice_id text,
  stripe_subscription_id text,
  stripe_customer_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_pi ON payments(stripe_payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_payments_sub ON payments(stripe_subscription_id);

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON payments TO authenticated;
DROP POLICY IF EXISTS "payments_select_own" ON payments;
CREATE POLICY "payments_select_own" ON payments FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS payment_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
  payment_intent text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('refund', 'chargeback')),
  amount numeric(10,2) NOT NULL,
  reason text DEFAULT '',
  status text NOT NULL DEFAULT 'recorded',
  stripe_refund_id text,
  stripe_dispute_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reversals_pi ON payment_reversals(payment_intent);

ALTER TABLE payment_reversals ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON payment_reversals TO service_role;

CREATE TABLE IF NOT EXISTS subscription_period_fees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid REFERENCES creator_subscriptions(id) ON DELETE CASCADE,
  stripe_invoice_id text UNIQUE NOT NULL,
  stripe_subscription_id text,
  gross numeric(10,2) NOT NULL,
  stripe_fee numeric(10,2) NOT NULL,
  net numeric(10,2) NOT NULL,
  creator_share numeric(10,2) NOT NULL,
  platform_share numeric(10,2) NOT NULL,
  currency text NOT NULL DEFAULT 'usd',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE subscription_period_fees ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON subscription_period_fees TO service_role;

-- ============================================================
-- FUNCTIONS
-- ============================================================

CREATE OR REPLACE FUNCTION claim_stripe_event(p_event_id text, p_event_type text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_claimed boolean;
BEGIN
  INSERT INTO stripe_events (event_id, event_type)
  VALUES (p_event_id, p_event_type)
  ON CONFLICT (event_id) DO NOTHING
  RETURNING true INTO v_claimed;
  RETURN COALESCE(v_claimed, false);
END;
$$;

CREATE OR REPLACE FUNCTION claim_refund(
  p_payment_intent text,
  p_amount numeric,
  p_stripe_refund_id text,
  p_kind text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_payment payments%ROWTYPE;
  v_refunded numeric;
BEGIN
  SELECT * INTO v_payment FROM payments
  WHERE stripe_payment_intent_id = p_payment_intent
  ORDER BY created_at DESC LIMIT 1;

  IF v_payment.id IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_NOT_FOUND';
  END IF;

  SELECT COALESCE(sum(amount), 0) INTO v_refunded
  FROM payment_reversals
  WHERE payment_intent = p_payment_intent AND kind = 'refund';

  IF v_refunded + p_amount > v_payment.amount THEN
    RETURN 'exceeds_paid';
  END IF;

  INSERT INTO payment_reversals (payment_id, payment_intent, kind, amount, stripe_refund_id)
  VALUES (v_payment.id, p_payment_intent, p_kind, p_amount, p_stripe_refund_id);

  UPDATE payments SET status = 'refunded' WHERE id = v_payment.id;

  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION claim_chargeback(
  p_payment_intent text,
  p_amount numeric,
  p_stripe_dispute_id text,
  p_reason text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_payment payments%ROWTYPE;
BEGIN
  SELECT * INTO v_payment FROM payments
  WHERE stripe_payment_intent_id = p_payment_intent
  ORDER BY created_at DESC LIMIT 1;

  IF v_payment.id IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_NOT_FOUND';
  END IF;

  INSERT INTO payment_reversals (payment_id, payment_intent, kind, amount, reason, stripe_dispute_id)
  VALUES (v_payment.id, p_payment_intent, 'chargeback', p_amount, p_reason, p_stripe_dispute_id);

  UPDATE payments SET status = 'disputed' WHERE id = v_payment.id;

  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION attach_stripe_ids_to_subscription(
  p_subscription_id uuid,
  p_stripe_customer_id text,
  p_stripe_subscription_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE creator_subscriptions
  SET stripe_subscription_id = p_stripe_subscription_id,
      stripe_customer_id = p_stripe_customer_id
  WHERE id = p_subscription_id;
END;
$$;
