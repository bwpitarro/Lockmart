/*
# Phase 6 §8 security hardening: client privileges and admin copy-flag review

1. Plain-English summary
   The production audit found three database-side gaps. (a) The copy-pick
   detection queue had buttons with no server action and, worse, every
   signed-in user could directly rewrite or delete those flags through the
   API. (b) The player-stats table, which feeds automatic prop-pick grading,
   accepted writes from any signed-in user. (c) Internal ledger and audit
   tables (Stripe events, payment reversals, subscription fees, credit
   allocations, refund reviews, grading runs, admin game actions, payment
   records, grading history) held table-wide write grants for end-user roles.
   Row-level security already denied those writes in practice (no policies),
   but the grants were broader than needed. This migration fixes all three
   and adds the missing admin RPC so the copy-flag queue buttons actually
   work.

2. New functions
   - `admin_review_copy_flag(p_flag_id, p_action, p_notes)` — SECURITY DEFINER,
     admin-only. Action is one of: confirm_legitimate, confirm_copied,
     warn_user, suspend_user. Marks the flag ADMIN REVIEW with the action and
     note recorded; suspend_user also restricts the flagged pick's author
     (data fully preserved), reusing the Phase 5 restriction fields.

3. Security changes
   - `pick_copy_flags`: INSERT/UPDATE/DELETE revoked from anon and
     authenticated; the read policy is now admin-only instead of world-read.
     Reviewing flags happens through the new admin RPC only.
   - `player_stats`: INSERT/UPDATE/DELETE policies narrowed from "everyone"
     to admins only (stats feed grading and must not be client-forgeable);
     public read is preserved for display.
   - Ledger/audit tables (`stripe_events`, `payment_reversals`,
     `subscription_period_fees`, `credit_allocations`, `credit_refund_reviews`,
     `admin_game_actions`, `pick_grading_history`, `grading_runs`, `payments`):
     INSERT/UPDATE/DELETE/TRUNCATE revoked from anon and authenticated. These
     are written exclusively by the Stripe webhook, edge functions, and admin
     RPCs (service_role unaffected). SELECT grants are untouched; RLS still
     governs which rows a client can see.
   - service_role privileges are unchanged everywhere.

4. Notes
   - No data changes; grants, policies, and one new function only.
   - Uses the standard admin identity check (profiles.user_id = auth.uid()).
*/

-- 1. Admin copy-flag review function
CREATE OR REPLACE FUNCTION admin_review_copy_flag(
  p_flag_id uuid,
  p_action text,
  p_notes text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_flagged_user uuid;
BEGIN
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = v_admin AND is_admin) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_action NOT IN ('confirm_legitimate','confirm_copied','warn_user','suspend_user') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;
  IF p_notes IS NULL OR length(trim(p_notes)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT p.user_id INTO v_flagged_user
  FROM picks p
  WHERE p.id = (SELECT flagged_pick_id FROM pick_copy_flags WHERE id = p_flag_id);

  UPDATE pick_copy_flags
  SET review_status = 'ADMIN REVIEW',
      admin_notes = p_action || ': ' || trim(p_notes) || ' — by admin ' || v_admin::text || ' at ' || to_char(now(), 'YYYY-MM-DD HH24:MI')
  WHERE id = p_flag_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FLAG_NOT_FOUND';
  END IF;

  IF p_action = 'suspend_user' AND v_flagged_user IS NOT NULL THEN
    UPDATE profiles
    SET restricted_at = now(),
        restricted_reason = 'Copy-pick integrity action: ' || trim(p_notes)
    WHERE user_id = v_flagged_user AND restricted_at IS NULL;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_review_copy_flag(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_review_copy_flag(uuid, text, text) TO authenticated;

-- 2. pick_copy_flags: admin-only writes, admin-only reads
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON pick_copy_flags FROM anon, authenticated;

DROP POLICY IF EXISTS "flags_read_auth" ON pick_copy_flags;
DROP POLICY IF EXISTS "flags_write_auth" ON pick_copy_flags;
DROP POLICY IF EXISTS "flags_update_auth" ON pick_copy_flags;

CREATE POLICY "flags_admin_read" ON pick_copy_flags FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin));

-- 3. player_stats: only admins may write stats
DROP POLICY IF EXISTS "insert_player_stats" ON player_stats;
DROP POLICY IF EXISTS "update_player_stats" ON player_stats;
DROP POLICY IF EXISTS "delete_player_stats" ON player_stats;

CREATE POLICY "stats_admin_insert" ON player_stats FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin));

CREATE POLICY "stats_admin_update" ON player_stats FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin));

CREATE POLICY "stats_admin_delete" ON player_stats FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles a WHERE a.user_id = auth.uid() AND a.is_admin));

-- 4. Ledger and audit tables: no direct client writes (webhook/service-role only)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON stripe_events FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON payment_reversals FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON subscription_period_fees FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON credit_allocations FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON credit_refund_reviews FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON admin_game_actions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON pick_grading_history FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON grading_runs FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON payments FROM anon, authenticated;