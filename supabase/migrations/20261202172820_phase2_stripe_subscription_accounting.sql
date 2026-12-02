/*
# Phase 2 — Stripe Subscription Accounting Functions

## 1. Overview
Adds the remaining server-side functions the webhook needs: find a subscription by
its Stripe subscription id, deactivate it (cancellation/failed payment), and record
a verified paid subscription payment using the official earnings formula:
net = gross - actual Stripe fee; creator = 80% of net; LockMart = 20% of net.
All functions are SECURITY DEFINER and granted to service_role only.

## 2. Functions
- find_subscription_by_stripe_id(text) RETURNS uuid — the live subscription row id, or NULL.
- deactivate_subscription_by_stripe_id(text, text) — sets status and canceled_at for
  the matching active subscription.
- record_paid_subscription(uuid, uuid, numeric, numeric, text, text) — activates the
  subscription, stores the fee breakdown in subscription_period_fees, records
  creator_payouts (creator's 80% share) and a wallet transaction. Idempotent on
  invoice id. Returns jsonb {activated, idempotent, creator_share, platform_share, net}.

## 3. Security
- EXECUTE revoked from PUBLIC/anon, granted to service_role only.
- No changes to existing tables or Phase 1 functions.
*/

CREATE OR REPLACE FUNCTION find_subscription_by_stripe_id(p_stripe_subscription_id text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  SELECT id FROM creator_subscriptions
  WHERE stripe_subscription_id = p_stripe_subscription_id
  ORDER BY created_at DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION deactivate_subscription_by_stripe_id(
  p_stripe_subscription_id text,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE creator_subscriptions
  SET status = p_status,
      canceled_at = CASE WHEN p_status IN ('canceled', 'expired', 'incomplete') THEN now() ELSE canceled_at END
  WHERE stripe_subscription_id = p_stripe_subscription_id
    AND status = 'active';
END;
$$;

CREATE OR REPLACE FUNCTION record_paid_subscription(
  p_subscriber_id uuid,
  p_creator_id uuid,
  p_gross numeric,
  p_stripe_fee numeric,
  p_invoice_id text,
  p_stripe_subscription_id text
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

  v_period_end := now() + interval '30 days';

  UPDATE creator_subscriptions
  SET status = 'active',
      current_period_start = now(),
      current_period_end = v_period_end,
      canceled_at = NULL,
      payment_status = 'current',
      monthly_price = p_gross,
      creator_payout = v_creator_share,
      platform_fee = v_platform_share,
      stripe_subscription_id = COALESCE(p_stripe_subscription_id, stripe_subscription_id),
      stripe_customer_id = COALESCE(stripe_customer_id, stripe_customer_id)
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

REVOKE EXECUTE ON FUNCTION find_subscription_by_stripe_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION find_subscription_by_stripe_id(text) TO service_role;
REVOKE EXECUTE ON FUNCTION deactivate_subscription_by_stripe_id(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION deactivate_subscription_by_stripe_id(text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION record_paid_subscription(uuid, uuid, numeric, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_paid_subscription(uuid, uuid, numeric, numeric, text, text) TO service_role;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT oid::regprocedure AS fn
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname IN ('claim_stripe_event', 'claim_refund', 'claim_chargeback', 'attach_stripe_ids_to_subscription')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.fn);
  END LOOP;
END $$;
