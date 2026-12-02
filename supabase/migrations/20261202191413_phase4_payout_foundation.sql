/*
# Phase 4 — Payout foundation: withdrawal requests, reservations, Connect accounts, audit trail

1. Summary
   Adds the missing payout layer on top of the existing financial system.
   The existing `transactions` table remains the single source of truth for
   withdrawable money. A withdrawal request reserves funds by inserting ONE
   new ledger row (source 'withdrawal_request') with status 'reserved'; the
   request lifecycle moves that row's status: reserved -> paid (on success)
   or reversed (on rejection/failure, releasing funds). Earning rows are
   never modified, keeping history immutable.

2. New tables
   - `payout_requests` — one creator withdrawal request:
     id, creator_id, amount, status (pending/approved/processing/paid/rejected/failed),
     rejection_reason, stripe_payout_reference, requested_at, reviewed_by,
     reviewed_at, completed_at, completed_by.
     A partial unique index allows only ONE active request per creator
     (pending/approved/processing) — duplicate requests are impossible.
   - `payout_request_events` — append-only audit trail: request_id, actor_id,
     action, reason, created_at. Every state change appends a row.
   - `stripe_connect_accounts` — one row per user: stripe_account_id,
     onboarding_status (incomplete/pending/complete), payouts_enabled,
     details_submitted, charges_enabled. Written only by server code.

3. New functions (SECURITY DEFINER, search_path pinned)
   - `get_payout_summary()` — the caller's earnings breakdown: lifetime,
     available, reserved, withdrawn, per-category sums, minimum withdrawal,
     eligibility, active request id.
   - `request_payout(p_amount)` — creator requests a withdrawal. Validates
     server-side: amount >= minimum, <= available balance, no active request.
     Uses a per-user transaction advisory lock so two simultaneous requests
     can never reserve the same money. Inserts the request, the reserved
     ledger row, and an audit event atomically.
   - `cancel_payout_request(p_request_id)` — creator cancels own PENDING
     request; releases the reservation.
   - `admin_review_payout(p_request_id, p_action, p_reason)` — admin-only
     (checked server-side against profiles.is_admin). Actions: approve,
     reject (reason required), processing. Rejection releases the reserved
     funds. Records admin identity + reason in the audit trail.
   - `admin_complete_payout(p_request_id, p_stripe_reference, p_success, p_note)`
     — admin-only. Marks an approved/processing request paid (with the Stripe
     reference) or failed (releasing the reservation). Idempotent: a request
     already paid or failed cannot be completed again. Duplicate Stripe
     references are rejected.

4. Constants
   - Minimum withdrawal = $25.00 — the value the wallet UI has always
     displayed; now enforced server-side. Flagged for owner approval.

5. Security
   - RLS enabled on all three new tables.
   - payout_requests: SELECT for owner or admin only. No client INSERT/UPDATE.
   - payout_request_events: SELECT for owner or admin only. No client writes.
   - stripe_connect_accounts: SELECT own only. No client writes.
   - Writes happen only inside the SECURITY DEFINER functions above, which
     verify the caller (auth.uid()) or admin status server-side.
   - service_role granted full access for edge functions (Stripe Connect sync,
     payout execution). authenticated granted SELECT per above.
*/

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  amount numeric(10,2) NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','processing','paid','rejected','failed')),
  rejection_reason text,
  stripe_payout_reference text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  completed_at timestamptz,
  completed_by uuid
);

CREATE UNIQUE INDEX IF NOT EXISTS payout_requests_one_active_per_creator
  ON payout_requests (creator_id)
  WHERE status IN ('pending','approved','processing');

CREATE INDEX IF NOT EXISTS payout_requests_creator_idx ON payout_requests (creator_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS payout_requests_status_idx ON payout_requests (status, requested_at DESC);

CREATE TABLE IF NOT EXISTS payout_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES payout_requests(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payout_request_events_request_idx ON payout_request_events (request_id, created_at);

CREATE TABLE IF NOT EXISTS stripe_connect_accounts (
  user_id uuid PRIMARY KEY,
  stripe_account_id text NOT NULL,
  onboarding_status text NOT NULL DEFAULT 'incomplete'
    CHECK (onboarding_status IN ('incomplete','pending','complete')),
  payouts_enabled boolean NOT NULL DEFAULT false,
  details_submitted boolean NOT NULL DEFAULT false,
  charges_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------

ALTER TABLE payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_request_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE stripe_connect_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payout_requests_select_own_or_admin" ON payout_requests;
CREATE POLICY "payout_requests_select_own_or_admin" ON payout_requests
FOR SELECT TO authenticated
USING (
  creator_id = auth.uid()
  OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin)
);

DROP POLICY IF EXISTS "payout_request_events_select_own_or_admin" ON payout_request_events;
CREATE POLICY "payout_request_events_select_own_or_admin" ON payout_request_events
FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM payout_requests r WHERE r.id = request_id AND r.creator_id = auth.uid())
  OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin)
);

DROP POLICY IF EXISTS "stripe_connect_accounts_select_own" ON stripe_connect_accounts;
CREATE POLICY "stripe_connect_accounts_select_own" ON stripe_connect_accounts
FOR SELECT TO authenticated
USING (user_id = auth.uid());

GRANT SELECT ON payout_requests TO authenticated;
GRANT SELECT ON payout_request_events TO authenticated;
GRANT SELECT ON stripe_connect_accounts TO authenticated;
GRANT ALL ON payout_requests TO service_role;
GRANT ALL ON payout_request_events TO service_role;
GRANT ALL ON stripe_connect_accounts TO service_role;

-- ------------------------------------------------------------
-- Functions
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION get_payout_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    'reserved', (SELECT COALESCE(sum(amount),0) FROM transactions WHERE user_id = v_user AND status = 'reserved'),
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
$$;

CREATE OR REPLACE FUNCTION request_payout(p_amount numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  SELECT COALESCE(sum(amount),0) INTO v_available
  FROM transactions
  WHERE user_id = v_user AND status = 'available';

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
$$;

CREATE OR REPLACE FUNCTION cancel_payout_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_request payout_requests%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO v_request FROM payout_requests WHERE id = p_request_id;
  IF v_request.id IS NULL OR v_request.creator_id <> v_user THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'NOT_CANCELLABLE';
  END IF;

  UPDATE payout_requests
  SET status = 'rejected', rejection_reason = 'cancelled_by_creator',
      reviewed_by = v_user, reviewed_at = now()
  WHERE id = p_request_id;

  UPDATE transactions SET status = 'reversed'
  WHERE transaction_id = 'wd_' || p_request_id::text AND source = 'withdrawal_request' AND status = 'reserved';

  INSERT INTO payout_request_events (request_id, actor_id, action, reason)
  VALUES (p_request_id, v_user, 'cancelled_by_creator', 'creator cancelled pending request');

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION admin_review_payout(p_request_id uuid, p_action text, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_request payout_requests%ROWTYPE;
BEGIN
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_admin AND is_admin) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_action NOT IN ('approve','reject','processing') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;
  IF p_action = 'reject' AND (p_reason IS NULL OR length(trim(p_reason)) < 3) THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_request FROM payout_requests WHERE id = p_request_id FOR UPDATE;
  IF v_request.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF p_action = 'approve' THEN
    IF v_request.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE payout_requests SET status = 'approved', reviewed_by = v_admin, reviewed_at = now()
    WHERE id = p_request_id;
    INSERT INTO payout_request_events (request_id, actor_id, action)
    VALUES (p_request_id, v_admin, 'approved');

  ELSIF p_action = 'processing' THEN
    IF v_request.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE payout_requests SET status = 'processing', reviewed_by = v_admin, reviewed_at = now()
    WHERE id = p_request_id;
    INSERT INTO payout_request_events (request_id, actor_id, action)
    VALUES (p_request_id, v_admin, 'marked_processing');

  ELSE -- reject
    IF v_request.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    UPDATE payout_requests
    SET status = 'rejected', rejection_reason = trim(p_reason),
        reviewed_by = v_admin, reviewed_at = now()
    WHERE id = p_request_id;
    UPDATE transactions SET status = 'reversed'
    WHERE transaction_id = 'wd_' || p_request_id::text AND source = 'withdrawal_request' AND status = 'reserved';
    INSERT INTO payout_request_events (request_id, actor_id, action, reason)
    VALUES (p_request_id, v_admin, 'rejected', trim(p_reason));
  END IF;

  RETURN jsonb_build_object('ok', true, 'status',
    (SELECT status FROM payout_requests WHERE id = p_request_id));
END;
$$;

CREATE OR REPLACE FUNCTION admin_complete_payout(p_request_id uuid, p_stripe_reference text DEFAULT NULL, p_success boolean DEFAULT true, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_request payout_requests%ROWTYPE;
BEGIN
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_admin AND is_admin) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT * INTO v_request FROM payout_requests WHERE id = p_request_id FOR UPDATE;
  IF v_request.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  IF v_request.status IN ('paid','failed','rejected') THEN
    -- Idempotent completion: a settled request can never settle again.
    RAISE EXCEPTION 'ALREADY_SETTLED';
  END IF;
  IF p_success AND v_request.status NOT IN ('approved','processing') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;
  IF p_stripe_reference IS NOT NULL AND EXISTS (
    SELECT 1 FROM payout_requests WHERE stripe_payout_reference = p_stripe_reference AND id <> p_request_id
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_REFERENCE';
  END IF;

  IF p_success THEN
    UPDATE payout_requests
    SET status = 'paid', stripe_payout_reference = p_stripe_reference,
        completed_at = now(), completed_by = v_admin
    WHERE id = p_request_id;
    UPDATE transactions SET status = 'paid'
    WHERE transaction_id = 'wd_' || p_request_id::text AND source = 'withdrawal_request' AND status = 'reserved';
    INSERT INTO payout_request_events (request_id, actor_id, action, reason)
    VALUES (p_request_id, v_admin, 'paid', coalesce(p_note, p_stripe_reference));
  ELSE
    UPDATE payout_requests
    SET status = 'failed', completed_at = now(), completed_by = v_admin
    WHERE id = p_request_id;
    UPDATE transactions SET status = 'reversed'
    WHERE transaction_id = 'wd_' || p_request_id::text AND source = 'withdrawal_request' AND status = 'reserved';
    INSERT INTO payout_request_events (request_id, actor_id, action, reason)
    VALUES (p_request_id, v_admin, 'failed', coalesce(p_note, 'payout failed'));
  END IF;

  RETURN jsonb_build_object('ok', true, 'status',
    (SELECT status FROM payout_requests WHERE id = p_request_id));
END;
$$;

REVOKE EXECUTE ON FUNCTION get_payout_summary() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION request_payout(numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION cancel_payout_request(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION admin_review_payout(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION admin_complete_payout(uuid, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_payout_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION request_payout(numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION cancel_payout_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_review_payout(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_complete_payout(uuid, text, boolean, text) TO authenticated;