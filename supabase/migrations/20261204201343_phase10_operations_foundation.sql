/*
# Phase 10: operations foundation — support notes, feedback, security events, reconciliation (rev 3)

Rev 3 change: refunds counter now uses `credit_refund_reviews.review_status` (real column name)
and counts non-null flagged/needs_attention-style rows generically. Everything else identical to rev 2.

1. New Tables
- `support_request_events` — append-only admin action history on support tickets (internal notes never customer-visible).
- `user_feedback` — one rating row per user (score 1-5 + optional comment).
- `purchase_dropoffs` — checkout-start analytics rows (kind: credits|subscription).
- `security_events` — append-only security signals (rate_limited, state_bypass_attempt,
  grading_manipulation_attempt, payment_repeated_failure, auth_failure_spike, other).

2. Modified Tables
- None.

3. New Functions (SECURITY DEFINER, internal admin/auth checks, EXECUTE revoked from PUBLIC/anon)
- get_admin_support_events(uuid), admin_add_support_note(uuid, text)
- get_admin_reconciliation() — read-only financial snapshot with discrepancy flags; never mutates history.
- get_admin_retention_report() — feedback, funnel, first/repeat buyers, cancellations, creator activity.
- get_admin_security_events(int), record_purchase_dropoff(text, int, uuid).

4. Security
- RLS enabled everywhere; deny-by-default on the three audit tables (no client policies);
  user_feedback owner-scoped. Least-privilege grants.

5. Notes
- Read-only reconciliation; no historical records modified.
- Compensation rules untouched: $0.50 per unlock, 80/20 after Stripe fees, $10/10 + $25/25 bundles.
*/

CREATE TABLE IF NOT EXISTS support_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES support_requests(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL CHECK (action IN ('opened','viewed','started','replied','resolved','reopened','note_added')),
  note text CHECK (note IS NULL OR length(note) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE support_request_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON support_request_events TO authenticated;

CREATE TABLE IF NOT EXISTS user_feedback (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  score int NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_feedback" ON user_feedback;
CREATE POLICY "select_own_feedback" ON user_feedback FOR SELECT
TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "upsert_own_feedback" ON user_feedback;
CREATE POLICY "upsert_own_feedback" ON user_feedback FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_feedback" ON user_feedback;
CREATE POLICY "update_own_feedback" ON user_feedback FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE (score, comment) ON user_feedback TO authenticated;

CREATE TABLE IF NOT EXISTS purchase_dropoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  kind text NOT NULL CHECK (kind IN ('credits','subscription')),
  bundle_size int CHECK (bundle_size IS NULL OR (bundle_size BETWEEN 1 AND 1000)),
  creator_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE purchase_dropoffs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "insert_own_dropoff" ON purchase_dropoffs;
CREATE POLICY "insert_own_dropoff" ON purchase_dropoffs FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

GRANT INSERT ON purchase_dropoffs TO authenticated;

CREATE TABLE IF NOT EXISTS security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  event_type text NOT NULL CHECK (event_type IN ('rate_limited','state_bypass_attempt','grading_manipulation_attempt','payment_repeated_failure','auth_failure_spike','other')),
  detail text CHECK (detail IS NULL OR length(detail) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE security_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON security_events TO authenticated;

CREATE INDEX IF NOT EXISTS idx_support_events_request ON support_request_events (request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_events_created ON security_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dropoffs_created ON purchase_dropoffs (created_at DESC);

CREATE OR REPLACE FUNCTION get_admin_support_events(p_request_id uuid)
RETURNS TABLE (id uuid, actor_id uuid, action text, note text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  RETURN QUERY SELECT e.id, e.actor_id, e.action, e.note, e.created_at
    FROM support_request_events e WHERE e.request_id = p_request_id
    ORDER BY e.created_at DESC LIMIT 100;
END;
$$;

CREATE OR REPLACE FUNCTION admin_add_support_note(p_request_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  IF p_note IS NULL OR length(trim(p_note)) < 3 THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;

  INSERT INTO support_request_events (request_id, actor_id, action, note)
  VALUES (p_request_id, auth.uid(), 'note_added', trim(p_note));

  IF NOT FOUND THEN RAISE EXCEPTION 'REQUEST_NOT_FOUND'; END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION get_admin_reconciliation()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  SELECT jsonb_build_object(
    'checked_at', now(),
    'bundles', jsonb_build_object(
      'paid_total', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid'),
      'pending_total', (SELECT count(*) FROM payments WHERE kind='credits' AND status='pending'),
      'paid_amount', (SELECT COALESCE(sum(amount),0) FROM payments WHERE kind='credits' AND status='paid'),
      'paid_10s', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND bundle_size=10),
      'paid_25s', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND bundle_size=25),
      'paid_missing_intent', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id=''))
    ),
    'subscriptions', jsonb_build_object(
      'active_subs', (SELECT count(*) FROM creator_subscriptions WHERE status='active'),
      'invoices_recorded', (SELECT count(*) FROM transactions WHERE transaction_id ILIKE 'in_%'),
      'paid_invoice_rows', (SELECT count(*) FROM payments WHERE kind='subscription' AND status='paid')
    ),
    'unlock_earnings', jsonb_build_object(
      'ledger_rows', (SELECT count(*) FROM creator_earnings),
      'ledger_total', (SELECT COALESCE(sum(earnings),0) FROM creator_earnings),
      'unlock_rows', (SELECT count(*) FROM unlocked_picks),
      'flat_rate_ok', (SELECT NOT EXISTS (SELECT 1 FROM creator_earnings WHERE earnings <> 0.50))
    ),
    'payouts', jsonb_build_object(
      'pending', (SELECT count(*) FROM payout_requests WHERE status='pending'),
      'approved_processing', (SELECT count(*) FROM payout_requests WHERE status IN ('approved','processing')),
      'paid_total', (SELECT count(*) FROM payout_requests WHERE status='paid'),
      'paid_amount', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status='paid'),
      'rejected_failed', (SELECT count(*) FROM payout_requests WHERE status IN ('rejected','failed'))
    ),
    'creator_fund', jsonb_build_object(
      'balance', (SELECT COALESCE(total_balance,0) FROM creator_fund LIMIT 1),
      'monthly_addition', (SELECT COALESCE(monthly_addition,0) FROM creator_fund LIMIT 1)
    ),
    'refunds_disputes', jsonb_build_object(
      'failed_transactions', (SELECT count(*) FROM transactions WHERE status IN ('failed','canceled')),
      'refund_review_cases', (SELECT count(*) FROM credit_refund_reviews),
      'refunds_needing_review', (SELECT count(*) FROM credit_refund_reviews WHERE review_status NOT IN ('auto_approved','resolved'))
    ),
    'flags', jsonb_build_object(
      'paid_credits_without_intent', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id='')),
      'unlock_ledger_mismatch', (SELECT count(*) FROM creator_earnings WHERE earnings <> 0.50),
      'paid_subs_without_invoice', (SELECT count(*) FROM payments WHERE kind='subscription' AND status='paid' AND (stripe_invoice_id IS NULL OR stripe_invoice_id=''))
    )
  ) INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION get_admin_retention_report()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  SELECT jsonb_build_object(
    'checked_at', now(),
    'feedback', jsonb_build_object(
      'responses', (SELECT count(*) FROM user_feedback),
      'avg_score', (SELECT round(avg(score)::numeric, 2) FROM user_feedback),
      'low_scores', (SELECT count(*) FROM user_feedback WHERE score <= 2)
    ),
    'funnel', jsonb_build_object(
      'checkout_starts_30d', (SELECT count(*) FROM purchase_dropoffs WHERE created_at > now() - interval '30 days'),
      'completed_purchases_30d', (SELECT count(*) FROM payments WHERE status='paid' AND paid_at > now() - interval '30 days'),
      'first_time_buyers', (SELECT count(*) FROM (SELECT user_id FROM payments WHERE status='paid' GROUP BY user_id HAVING count(*)=1) f),
      'repeat_buyers', (SELECT count(*) FROM (SELECT user_id FROM payments WHERE status='paid' GROUP BY user_id HAVING count(*)>1) r)
    ),
    'cancellations', jsonb_build_object(
      'canceled_subs_total', (SELECT count(*) FROM creator_subscriptions WHERE status='canceled'),
      'active_subs', (SELECT count(*) FROM creator_subscriptions WHERE status='active')
    ),
    'creators', jsonb_build_object(
      'total_creators', (SELECT count(*) FROM profiles WHERE is_creator_enabled),
      'creators_with_subs', (SELECT count(DISTINCT creator_id) FROM creator_subscriptions WHERE status='active'),
      'creators_with_earnings', (SELECT count(DISTINCT user_id) FROM creator_earnings),
      'payout_requests_total', (SELECT count(*) FROM payout_requests)
    )
  ) INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION get_admin_security_events(p_limit int DEFAULT 100)
RETURNS TABLE (id uuid, user_id uuid, event_type text, detail text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  RETURN QUERY SELECT s.id, s.user_id, s.event_type, s.detail, s.created_at
    FROM security_events s ORDER BY s.created_at DESC LIMIT GREATEST(1, LEAST(p_limit, 500));
END;
$$;

CREATE OR REPLACE FUNCTION record_purchase_dropoff(p_kind text, p_bundle_size int DEFAULT NULL, p_creator_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF p_kind NOT IN ('credits','subscription') THEN RAISE EXCEPTION 'INVALID_KIND'; END IF;
  INSERT INTO purchase_dropoffs (user_id, kind, bundle_size, creator_id)
  VALUES (auth.uid(), p_kind, p_bundle_size, p_creator_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION get_admin_support_events(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION admin_add_support_note(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_admin_reconciliation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_admin_retention_report() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_admin_security_events(int) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION record_purchase_dropoff(text, int, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_admin_support_events(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_add_support_note(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION get_admin_reconciliation() TO authenticated;
GRANT EXECUTE ON FUNCTION get_admin_retention_report() TO authenticated;
GRANT EXECUTE ON FUNCTION get_admin_security_events(int) TO authenticated;
GRANT EXECUTE ON FUNCTION record_purchase_dropoff(text, int, uuid) TO authenticated;