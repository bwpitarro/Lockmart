/*
# Phase 5 — Compliance Foundation: State Availability, Eligibility Engine, Account Restrictions

## 1. Overview
Adds the Phase 5 compliance foundation without changing any money math: the 80/20
subscription split, the $0.50 per-unlock creator earning, bundle prices, the FIFO
credit spend, refund handling, and the withdrawal reservation ledger are all
preserved exactly as in Phases 1-4. This migration only ADDS checks before money
moves, plus admin tooling to control state availability and review flagged accounts.

## 2. New Tables
- `platform_settings` — key/value store for global platform switches.
  `key` (text PK), `value` (jsonb), `updated_at`, `updated_by`. Seeded with
  `global_available = true` (entire platform available).
- `compliance_reviews` — one row per flagged user issue needing admin attention.
  `user_id`, `kind` ('state_uncertain'|'age_underage'|'payout_restricted'|'manual'),
  `reason`, `status` ('open'|'resolved'), `created_by`, `created_at`,
  `resolved_at`, `resolved_by`, `resolution_note`.

## 3. Modified Tables
- `profiles`: ADD `state_code` (2-letter code), `state_verified` (bool, default false),
  `restricted_at` (timestamptz), `restricted_reason` (text). Backfill `state_code`
  from matching `state` names. `GRANT INSERT (state_code)` for signup capture only —
  state is set once at signup and is never client-updatable afterward.
- `state_eligibility` / `state_audit_log`: policies REPLACED. The old ones checked
  `profiles.id = auth.uid()` (wrong identity column); new ones use `user_id`.
  The audit log is no longer readable/writable by every user — admin-read only.
- `creator_subscriptions`: ADD `state_review_id uuid` (links to a compliance review).

## 4. New Functions
- `check_user_eligibility(p_user_id, p_action)` — service_role only, the single
  eligibility engine (platform switch, restriction, 18+ DOB math, per-action
  state flag). Returns {eligible, code, detail}.
- `admin_is_admin()` — helper: caller's profile is an admin (user_id = auth.uid()).
- `admin_set_state_availability(p_state_code, p_field, p_value, p_reason)` —
  admin-only toggle for any state_eligibility flag; reason required; writes state_audit_log.
- `admin_restrict_account` / `admin_restore_account` — admin-only account restriction.
- `admin_set_user_state` — admin-only state correction; resolves open reviews.
- `admin_resolve_review` — admin-only review resolution.
- `get_my_eligibility()` — a user's own eligibility snapshot (volatile: it may
  record an open state_uncertain review when their state is unknown).
- `get_admin_compliance_overview()` — admin-only dashboard payload.

## 5. Modified Functions (rewritten from the LIVE definitions; money logic untouched)
- `unlock_pick` — same FIFO credit spend, same $0.50 earning rows; gated: buyer
  passes platform/account/state 'picks' checks; NEW creator earning rows are
  skipped (and a payout_restricted review opened) when the creator is restricted
  or their state disallows creator_fund_accrual. Existing ledger rows untouched.
- `create_subscription` — same 80/20 split and upsert; subscriber passes
  'subscriptions' checks; creator must be monetization-eligible (CREATOR_INELIGIBLE).
- `request_payout` — same Phase 4 reservation logic (advisory lock, net spendable,
  reserved row); gated on 'withdrawals'; on block, an open payout_restricted
  review is recorded (idempotent) before raising.

## 6. New Triggers
- `enforce_signup_eligibility` BEFORE INSERT ON profiles — blocks client signups
  when the platform is closed, DOB is under 18, or the state is not open for
  new_users / unrecognized; opens a state_uncertain review when state is missing.
- `enforce_pick_state_eligibility` BEFORE INSERT ON picks — blocks direct-API pick
  posts from restricted users or states with picks=false. Both triggers are
  SECURITY DEFINER and bypassed for server-side operations (no JWT claims).

## 7. Security
- `platform_settings`, `compliance_reviews`: RLS on, service_role grants;
  compliance_reviews additionally admin-readable via policy.
- All admin functions verify admin inside; REVOKE from PUBLIC/anon; EXECUTE
  granted only to the intended role (authenticated or service_role).
- No client gains write access to money tables, state_eligibility, or state_audit_log.

## 8. Notes
- Nothing is deleted anywhere. Restriction is additive (flags + reviews); all
  existing accounts, picks, earnings, and history remain intact.
*/

-- ============================================================
-- PLATFORM SETTINGS (global switches)
-- ============================================================

CREATE TABLE IF NOT EXISTS platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

INSERT INTO platform_settings (key, value)
VALUES ('global_available', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON platform_settings TO service_role;

-- ============================================================
-- COMPLIANCE REVIEWS (flag for admin review, never delete)
-- ============================================================

CREATE TABLE IF NOT EXISTS compliance_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('state_uncertain','age_underage','payout_restricted','manual')),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_by text NOT NULL DEFAULT 'system',
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text
);

CREATE INDEX IF NOT EXISTS idx_compliance_reviews_user ON compliance_reviews(user_id);
CREATE INDEX IF NOT EXISTS idx_compliance_reviews_status ON compliance_reviews(status, kind);

ALTER TABLE compliance_reviews ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON compliance_reviews TO service_role;

DROP POLICY IF EXISTS "reviews_admin_read" ON compliance_reviews;
CREATE POLICY "reviews_admin_read" ON compliance_reviews FOR SELECT
TO authenticated
USING (EXISTS (
  SELECT 1 FROM profiles a
  WHERE a.user_id = auth.uid() AND a.is_admin
));

-- ============================================================
-- PROFILES: state capture + restriction fields
-- ============================================================

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS state_code text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS state_verified boolean NOT NULL DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS restricted_at timestamptz;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS restricted_reason text;

UPDATE profiles p
SET state_code = se.state_code
FROM state_eligibility se
WHERE p.state_code IS NULL
  AND p.state IS NOT NULL
  AND lower(trim(p.state)) = lower(se.state_name);

GRANT INSERT (state_code) ON profiles TO authenticated;

-- ============================================================
-- FIX BROKEN state_eligibility / state_audit_log POLICIES
-- ============================================================

DROP POLICY IF EXISTS "state_admin_insert" ON state_eligibility;
DROP POLICY IF EXISTS "state_admin_update" ON state_eligibility;
CREATE POLICY "state_admin_update" ON state_eligibility FOR UPDATE
TO authenticated
USING (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin))
WITH CHECK (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin));

DROP POLICY IF EXISTS "audit_read_auth" ON state_audit_log;
DROP POLICY IF EXISTS "audit_write_auth" ON state_audit_log;
CREATE POLICY "audit_admin_read" ON state_audit_log FOR SELECT
TO authenticated
USING (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin));

GRANT UPDATE ON state_eligibility TO authenticated;
GRANT SELECT ON state_audit_log TO authenticated;

-- ============================================================
-- SUBSCRIPTION STATE REVIEW LINK
-- ============================================================

ALTER TABLE creator_subscriptions ADD COLUMN IF NOT EXISTS state_review_id uuid REFERENCES compliance_reviews(id) ON DELETE SET NULL;

-- ============================================================
-- ELIGIBILITY ENGINE (service_role / edge functions only)
-- ============================================================

CREATE OR REPLACE FUNCTION check_user_eligibility(p_user_id uuid, p_action text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_global boolean;
  v_profile profiles%ROWTYPE;
  v_flags state_eligibility%ROWTYPE;
  v_is_payout boolean;
BEGIN
  SELECT COALESCE((SELECT (value #>> '{}')::boolean FROM platform_settings WHERE key = 'global_available'), true)
  INTO v_global;

  IF NOT v_global THEN
    RETURN jsonb_build_object('eligible', false, 'code', 'PLATFORM_UNAVAILABLE');
  END IF;

  SELECT * INTO v_profile FROM profiles WHERE user_id = p_user_id;
  IF v_profile.user_id IS NULL THEN
    RETURN jsonb_build_object('eligible', false, 'code', 'NOT_FOUND');
  END IF;

  IF v_profile.restricted_at IS NOT NULL THEN
    RETURN jsonb_build_object('eligible', false, 'code', 'ACCOUNT_RESTRICTED', 'detail', v_profile.restricted_reason);
  END IF;

  IF v_profile.date_of_birth IS NULL OR v_profile.date_of_birth + interval '18 years' > now() THEN
    RETURN jsonb_build_object('eligible', false, 'code', 'AGE_RESTRICTED');
  END IF;

  v_is_payout := p_action IN ('withdrawals', 'creator_payouts');

  IF v_profile.state_code IS NULL OR v_profile.state_code = '' THEN
    IF v_is_payout THEN
      RETURN jsonb_build_object('eligible', false, 'code', 'STATE_UNVERIFIED');
    END IF;
    RETURN jsonb_build_object('eligible', true, 'code', 'STATE_UNCERTAIN');
  END IF;

  SELECT * INTO v_flags FROM state_eligibility WHERE state_code = upper(v_profile.state_code);
  IF v_flags.state_code IS NULL THEN
    RETURN jsonb_build_object('eligible', false, 'code', 'STATE_UNKNOWN');
  END IF;

  IF NOT COALESCE((to_jsonb(v_flags) ->> p_action)::boolean, true) THEN
    RETURN jsonb_build_object('eligible', false, 'code', 'STATE_UNAVAILABLE', 'detail', p_action);
  END IF;

  RETURN jsonb_build_object('eligible', true, 'code', 'OK');
END;
$$;

-- ============================================================
-- ADMIN HELPERS
-- ============================================================

CREATE OR REPLACE FUNCTION admin_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.user_id = auth.uid() AND profiles.is_admin
  );
$$;

CREATE OR REPLACE FUNCTION admin_set_state_availability(
  p_state_code text,
  p_field text,
  p_value boolean,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row state_eligibility%ROWTYPE;
  v_previous boolean;
  v_admin_username text;
BEGIN
  IF NOT admin_is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF p_field NOT IN ('platform','new_users','subscriptions','picks','creator_payouts',
                     'game_lines','submitted_picks','creator_fund_accrual','withdrawals') THEN
    RAISE EXCEPTION 'INVALID_FIELD';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_row FROM state_eligibility WHERE state_code = upper(trim(p_state_code));
  IF v_row.state_code IS NULL THEN
    RAISE EXCEPTION 'STATE_NOT_FOUND';
  END IF;

  v_previous := (to_jsonb(v_row) ->> p_field)::boolean;

  EXECUTE format('UPDATE state_eligibility SET %I = $1 WHERE state_code = $2', p_field)
  USING p_value, upper(trim(p_state_code));

  SELECT username INTO v_admin_username FROM profiles WHERE user_id = auth.uid();

  INSERT INTO state_audit_log (state_name, field_changed, previous_status, new_status, admin_user, reason)
  VALUES (
    v_row.state_name,
    p_field,
    COALESCE(v_previous::text, 'null'),
    COALESCE(p_value::text, 'null'),
    v_admin_username,
    p_reason
  );

  RETURN jsonb_build_object('ok', true, 'state_code', upper(trim(p_state_code)), 'field', p_field, 'value', p_value);
END;
$$;

CREATE OR REPLACE FUNCTION admin_restrict_account(p_user_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username text;
  v_state text;
BEGIN
  IF NOT admin_is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  UPDATE profiles
  SET restricted_at = now(), restricted_reason = trim(p_reason)
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;

  SELECT username, COALESCE(state_code, state) INTO v_username, v_state FROM profiles WHERE user_id = p_user_id;

  INSERT INTO state_audit_log (state_name, field_changed, previous_status, new_status, admin_user, reason)
  VALUES (COALESCE(v_state, 'unknown'), 'account_restricted', 'false', 'true', v_username, trim(p_reason));

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION admin_restore_account(p_user_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username text;
  v_state text;
BEGIN
  IF NOT admin_is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  UPDATE profiles
  SET restricted_at = NULL, restricted_reason = NULL
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;

  SELECT username, COALESCE(state_code, state) INTO v_username, v_state FROM profiles WHERE user_id = p_user_id;

  INSERT INTO state_audit_log (state_name, field_changed, previous_status, new_status, admin_user, reason)
  VALUES (COALESCE(v_state, 'unknown'), 'account_restricted', 'true', 'false', v_username, trim(p_reason));

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION admin_set_user_state(p_user_id uuid, p_state_code text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old text;
  v_username text;
  v_state_name text;
BEGIN
  IF NOT admin_is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;

  SELECT state_name INTO v_state_name FROM state_eligibility WHERE state_code = upper(trim(p_state_code));
  IF v_state_name IS NULL THEN
    RAISE EXCEPTION 'STATE_NOT_FOUND';
  END IF;

  SELECT state_code INTO v_old FROM profiles WHERE user_id = p_user_id;

  UPDATE profiles
  SET state_code = upper(trim(p_state_code)), state_verified = true
  WHERE user_id = p_user_id;

  SELECT username INTO v_username FROM profiles WHERE user_id = p_user_id;

  INSERT INTO state_audit_log (state_name, field_changed, previous_status, new_status, admin_user, reason)
  VALUES (v_state_name, 'user_state_code', COALESCE(v_old, 'null'), upper(trim(p_state_code)), v_username, trim(p_reason));

  -- The user's state is now known and admin-verified: resolve open reviews.
  UPDATE compliance_reviews
  SET status = 'resolved',
      resolved_at = now(),
      resolved_by = auth.uid(),
      resolution_note = 'state set to ' || upper(trim(p_state_code)) || ' by admin'
  WHERE user_id = p_user_id
    AND status = 'open'
    AND kind IN ('state_uncertain', 'payout_restricted');

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id, 'state_code', upper(trim(p_state_code)));
END;
$$;

CREATE OR REPLACE FUNCTION admin_resolve_review(p_review_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT admin_is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  UPDATE compliance_reviews
  SET status = 'resolved',
      resolved_at = now(),
      resolved_by = auth.uid(),
      resolution_note = p_note
  WHERE id = p_review_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REVIEW_NOT_FOUND';
  END IF;

  RETURN jsonb_build_object('ok', true, 'review_id', p_review_id);
END;
$$;

-- ============================================================
-- USER + ADMIN READ MODELS
-- ============================================================

CREATE OR REPLACE FUNCTION get_my_eligibility()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_result jsonb;
  v_code text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT check_user_eligibility(v_user, 'withdrawals') INTO v_result;
  IF (v_result ->> 'eligible')::boolean THEN
    SELECT check_user_eligibility(v_user, 'subscriptions') INTO v_result;
  END IF;
  v_code := v_result ->> 'code';

  -- A user whose state the platform does not know is flagged once for review.
  IF v_code = 'STATE_UNCERTAIN' THEN
    INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
    SELECT v_user, 'state_uncertain', 'no_state_on_profile', 'system'
    WHERE NOT EXISTS (
      SELECT 1 FROM compliance_reviews
      WHERE user_id = v_user AND kind = 'state_uncertain' AND status = 'open'
    );
  END IF;

  RETURN jsonb_build_object(
    'code', v_code,
    'eligible', (v_result ->> 'eligible')::boolean,
    'detail', v_result -> 'detail',
    'restricted', EXISTS (SELECT 1 FROM profiles WHERE user_id = v_user AND restricted_at IS NOT NULL),
    'state_code', (SELECT state_code FROM profiles WHERE user_id = v_user)
  );
END;
$$;

CREATE OR REPLACE FUNCTION get_admin_compliance_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_states jsonb;
  v_uncertain jsonb;
  v_underage jsonb;
  v_restricted jsonb;
  v_reviews jsonb;
  v_audit jsonb;
BEGIN
  IF NOT admin_is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(se) ORDER BY se.state_name), '[]'::jsonb)
  INTO v_states
  FROM state_eligibility se;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', p.user_id, 'username', p.username, 'email', p.email,
    'is_creator', p.is_creator_enabled, 'created_at', p.created_at
  ) ORDER BY p.created_at), '[]'::jsonb)
  INTO v_uncertain
  FROM profiles p
  WHERE (p.state_code IS NULL OR p.state_code = '')
    AND NOT EXISTS (
      SELECT 1 FROM compliance_reviews cr
      WHERE cr.user_id = p.user_id AND cr.kind = 'state_uncertain' AND cr.status = 'open'
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', p.user_id, 'username', p.username, 'email', p.email,
    'date_of_birth', p.date_of_birth
  )), '[]'::jsonb)
  INTO v_underage
  FROM profiles p
  WHERE p.date_of_birth IS NOT NULL AND p.date_of_birth + interval '18 years' > now();

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', p.user_id, 'username', p.username, 'email', p.email,
    'restricted_at', p.restricted_at, 'restricted_reason', p.restricted_reason
  ) ORDER BY p.restricted_at DESC), '[]'::jsonb)
  INTO v_restricted
  FROM profiles p
  WHERE p.restricted_at IS NOT NULL;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cr.id, 'user_id', cr.user_id, 'username', pr.username, 'email', pr.email,
    'kind', cr.kind, 'reason', cr.reason, 'created_at', cr.created_at
  ) ORDER BY cr.created_at DESC), '[]'::jsonb)
  INTO v_reviews
  FROM compliance_reviews cr
  LEFT JOIN profiles pr ON pr.user_id = cr.user_id
  WHERE cr.status = 'open';

  SELECT COALESCE(jsonb_agg(row_to_json(al) ORDER BY al.created_at DESC), '[]'::jsonb)
  INTO v_audit
  FROM (
    SELECT * FROM state_audit_log ORDER BY created_at DESC LIMIT 50
  ) al;

  RETURN jsonb_build_object(
    'states', v_states,
    'uncertain_users', v_uncertain,
    'underage_users', v_underage,
    'restricted_users', v_restricted,
    'open_reviews', v_reviews,
    'audit_log', v_audit
  );
END;
$$;

-- ============================================================
-- REPLACED FINANCIAL FUNCTIONS (money logic preserved verbatim)
-- ============================================================

CREATE OR REPLACE FUNCTION unlock_pick(
  p_pick_id uuid DEFAULT NULL,
  p_parlay_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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
  v_buyer_restricted timestamptz;
  v_buyer_state text;
  v_creator_restricted timestamptz;
  v_creator_state text;
  v_creator_can_earn boolean;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF (p_pick_id IS NULL) = (p_parlay_id IS NULL) THEN
    RAISE EXCEPTION 'INVALID_REQUEST';
  END IF;

  -- Buyer-side compliance: platform switch, account restriction, state picks flag.
  IF NOT COALESCE((SELECT (value #>> '{}')::boolean FROM platform_settings WHERE key = 'global_available'), true) THEN
    RAISE EXCEPTION 'PLATFORM_UNAVAILABLE';
  END IF;

  SELECT restricted_at, state_code INTO v_buyer_restricted, v_buyer_state FROM profiles WHERE user_id = v_user;
  IF v_buyer_restricted IS NOT NULL THEN
    RAISE EXCEPTION 'ACCOUNT_RESTRICTED';
  END IF;
  IF v_buyer_state IS NOT NULL AND v_buyer_state <> '' THEN
    IF EXISTS (SELECT 1 FROM state_eligibility WHERE state_code = upper(v_buyer_state) AND (picks = false)) THEN
      RAISE EXCEPTION 'STATE_UNAVAILABLE';
    END IF;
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

  -- Creator-side compliance: a restricted creator or a state that disallows
  -- creator_fund_accrual stops NEW earning rows. Existing ledger rows are untouched.
  SELECT restricted_at, state_code INTO v_creator_restricted, v_creator_state
  FROM profiles WHERE user_id = v_creator;
  v_creator_can_earn := v_creator_restricted IS NULL
    AND (
      v_creator_state IS NULL
      OR v_creator_state = ''
      OR NOT EXISTS (
        SELECT 1 FROM state_eligibility
        WHERE state_code = upper(v_creator_state) AND (creator_fund_accrual = false)
      )
    );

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

    IF v_creator_can_earn THEN
      INSERT INTO creator_earnings (user_id, username, pick_id, unlocks_count, earnings, transaction_id)
      VALUES (v_creator, v_creator_username, p_pick_id, 1, 0.50, 'unlock_' || v_unlock_id::text);

      INSERT INTO transactions (user_id, transaction_id, amount, source, status)
      VALUES (v_creator, 'creator_earning_' || v_unlock_id::text, 0.50, 'creator_fund_unlock', 'available');
    ELSE
      -- Flag the creator once for admin review; the buyer still receives the pick.
      INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
      SELECT v_creator, 'payout_restricted', 'creator_state_ineligible_at_unlock', 'system'
      WHERE NOT EXISTS (
        SELECT 1 FROM compliance_reviews
        WHERE user_id = v_creator AND kind = 'payout_restricted' AND status = 'open'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'credits_remaining', COALESCE(v_remaining, 0),
    'subscribed', v_subscribed
  );
END;
$$;

CREATE OR REPLACE FUNCTION create_subscription(p_creator_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
v_user uuid := auth.uid();
v_price numeric;
v_enabled boolean;
v_payout numeric;
v_fee numeric;
v_sub_id uuid;
v_existing_status text;
v_subscriber_restricted timestamptz;
v_subscriber_state text;
v_creator_restricted timestamptz;
v_creator_state text;
BEGIN
IF v_user IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;
IF p_creator_id IS NULL OR p_creator_id = v_user THEN
RAISE EXCEPTION 'INVALID_CREATOR';
END IF;

-- Subscriber-side compliance: platform switch, restriction, state subscriptions flag.
IF NOT COALESCE((SELECT (value #>> '{}')::boolean FROM platform_settings WHERE key = 'global_available'), true) THEN
RAISE EXCEPTION 'PLATFORM_UNAVAILABLE';
END IF;

SELECT restricted_at, state_code INTO v_subscriber_restricted, v_subscriber_state FROM profiles WHERE user_id = v_user;
IF v_subscriber_restricted IS NOT NULL THEN
RAISE EXCEPTION 'ACCOUNT_RESTRICTED';
END IF;
IF v_subscriber_state IS NOT NULL AND v_subscriber_state <> '' THEN
IF EXISTS (SELECT 1 FROM state_eligibility WHERE state_code = upper(v_subscriber_state) AND (subscriptions = false)) THEN
RAISE EXCEPTION 'STATE_UNAVAILABLE';
END IF;
END IF;

SELECT subscription_price, is_creator_enabled INTO v_price, v_enabled
FROM profiles WHERE user_id = p_creator_id;
IF v_price IS NULL THEN
RAISE EXCEPTION 'CREATOR_NOT_FOUND';
END IF;
IF NOT v_enabled THEN
RAISE EXCEPTION 'CREATOR_NOT_ENABLED';
END IF;

-- Creator-side compliance: restricted creators and states that disallow
-- creator_payouts cannot take on new subscription revenue.
SELECT restricted_at, state_code INTO v_creator_restricted, v_creator_state
FROM profiles WHERE user_id = p_creator_id;
IF v_creator_restricted IS NOT NULL THEN
RAISE EXCEPTION 'CREATOR_INELIGIBLE';
END IF;
IF v_creator_state IS NOT NULL AND v_creator_state <> '' THEN
IF EXISTS (SELECT 1 FROM state_eligibility WHERE state_code = upper(v_creator_state) AND (creator_payouts = false)) THEN
RAISE EXCEPTION 'CREATOR_INELIGIBLE';
END IF;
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

CREATE OR REPLACE FUNCTION request_payout(p_amount numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
v_user uuid := auth.uid();
v_available numeric;
v_amount numeric(10,2);
v_request_id uuid;
v_restricted timestamptz;
v_state text;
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

-- Compliance gate: platform switch, restriction, state withdrawals flag.
-- A blocked request is flagged for admin review before the error is raised.
IF NOT COALESCE((SELECT (value #>> '{}')::boolean FROM platform_settings WHERE key = 'global_available'), true) THEN
INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
SELECT v_user, 'payout_restricted', 'platform_unavailable', 'system'
WHERE NOT EXISTS (
SELECT 1 FROM compliance_reviews
WHERE user_id = v_user AND kind = 'payout_restricted' AND status = 'open'
);
RAISE EXCEPTION 'PLATFORM_UNAVAILABLE';
END IF;

SELECT restricted_at, state_code INTO v_restricted, v_state FROM profiles WHERE user_id = v_user;

IF v_restricted IS NOT NULL THEN
INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
SELECT v_user, 'payout_restricted', 'account_restricted', 'system'
WHERE NOT EXISTS (
SELECT 1 FROM compliance_reviews
WHERE user_id = v_user AND kind = 'payout_restricted' AND status = 'open'
);
RAISE EXCEPTION 'ACCOUNT_RESTRICTED';
END IF;

IF v_state IS NULL OR v_state = '' THEN
INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
SELECT v_user, 'payout_restricted', 'state_unverified', 'system'
WHERE NOT EXISTS (
SELECT 1 FROM compliance_reviews
WHERE user_id = v_user AND kind = 'payout_restricted' AND status = 'open'
);
RAISE EXCEPTION 'STATE_UNVERIFIED';
END IF;

IF EXISTS (SELECT 1 FROM state_eligibility WHERE state_code = upper(v_state) AND (withdrawals = false)) THEN
INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
SELECT v_user, 'payout_restricted', 'state_withdrawals_disabled', 'system'
WHERE NOT EXISTS (
SELECT 1 FROM compliance_reviews
WHERE user_id = v_user AND kind = 'payout_restricted' AND status = 'open'
);
RAISE EXCEPTION 'STATE_UNAVAILABLE';
END IF;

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
$$;

-- ============================================================
-- TRIGGERS: signup + direct pick inserts (client path only)
-- ============================================================

CREATE OR REPLACE FUNCTION enforce_signup_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state_row state_eligibility%ROWTYPE;
BEGIN
  -- Server-side operations (service role / SQL editor) bypass client-facing checks.
  IF auth.uid() IS NULL AND COALESCE(current_setting('request.jwt.claims', true), '') = '' THEN
    RETURN NEW;
  END IF;

  IF NOT COALESCE((SELECT (value #>> '{}')::boolean FROM platform_settings WHERE key = 'global_available'), true) THEN
    RAISE EXCEPTION 'PLATFORM_UNAVAILABLE';
  END IF;

  -- Admin-created rows skip state checks (first admin may exist before any state config).
  IF NEW.is_admin THEN
    RETURN NEW;
  END IF;

  IF NEW.date_of_birth IS NULL OR NEW.date_of_birth + interval '18 years' > now() THEN
    RAISE EXCEPTION 'AGE_RESTRICTED';
  END IF;

  IF NEW.state_code IS NULL OR NEW.state_code = '' THEN
    INSERT INTO compliance_reviews (user_id, kind, reason, created_by)
    VALUES (NEW.user_id, 'state_uncertain', 'no_state_at_signup', 'system');
    RETURN NEW;
  END IF;

  SELECT * INTO v_state_row FROM state_eligibility WHERE state_code = upper(trim(NEW.state_code));
  IF v_state_row.state_code IS NULL THEN
    RAISE EXCEPTION 'STATE_UNKNOWN';
  END IF;

  IF v_state_row.new_users = false THEN
    RAISE EXCEPTION 'STATE_UNAVAILABLE';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_signup_eligibility ON profiles;
CREATE TRIGGER trg_enforce_signup_eligibility
BEFORE INSERT ON profiles
FOR EACH ROW EXECUTE FUNCTION enforce_signup_eligibility();

CREATE OR REPLACE FUNCTION enforce_pick_state_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restricted timestamptz;
  v_state text;
BEGIN
  -- Server-side operations (grading runs, seeds) bypass client-facing checks.
  IF auth.uid() IS NULL AND COALESCE(current_setting('request.jwt.claims', true), '') = '' THEN
    RETURN NEW;
  END IF;

  SELECT restricted_at, state_code INTO v_restricted, v_state FROM profiles WHERE user_id = NEW.user_id;

  IF v_restricted IS NOT NULL THEN
    RAISE EXCEPTION 'ACCOUNT_RESTRICTED';
  END IF;

  IF v_state IS NOT NULL AND v_state <> '' THEN
    IF EXISTS (SELECT 1 FROM state_eligibility WHERE state_code = upper(v_state) AND (picks = false)) THEN
      RAISE EXCEPTION 'STATE_UNAVAILABLE';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_pick_state_eligibility ON picks;
CREATE TRIGGER trg_enforce_pick_state_eligibility
BEFORE INSERT ON picks
FOR EACH ROW EXECUTE FUNCTION enforce_pick_state_eligibility();

-- ============================================================
-- GRANTS
-- ============================================================

REVOKE EXECUTE ON FUNCTION check_user_eligibility(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION check_user_eligibility(uuid, text) TO service_role;

REVOKE EXECUTE ON FUNCTION admin_is_admin() FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION admin_set_state_availability(text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_state_availability(text, text, boolean, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION admin_restrict_account(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_restrict_account(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION admin_restore_account(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_restore_account(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION admin_set_user_state(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_user_state(uuid, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION admin_resolve_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_resolve_review(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION get_my_eligibility() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_my_eligibility() TO authenticated;

REVOKE EXECUTE ON FUNCTION get_admin_compliance_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_admin_compliance_overview() TO authenticated;

REVOKE EXECUTE ON FUNCTION unlock_pick(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION unlock_pick(uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION create_subscription(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_subscription(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION request_payout(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION request_payout(numeric) TO authenticated;