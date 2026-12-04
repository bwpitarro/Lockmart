/*
# Phase 5 §8 hardening: column-scoped client privileges

1. Plain-English summary
   The compliance functions and triggers decide WHO may act. Column grants decide
   WHICH FIELDS the browser may write directly. Before this migration, signed-in
   users held table-wide write privileges on several tables, including fields
   that control their own restrictions and admin status. This migration keeps
   every policy unchanged and narrows only the direct-write surface to the exact
   columns the app's screens legitimately use. All privileged changes (state,
   restriction, admin, compliance flags, eligibility flags) already flow through
   SECURITY DEFINER functions that verify the caller, and those are unaffected.

2. Tables changed (grants only — no schema or policy changes)
   - `profiles`: INSERT narrowed to signup columns (identity + state_code, set
     once at signup). UPDATE narrowed to the four self-service fields the app
     writes (avatar_url, subscription_price, subscription_bio,
     is_creator_enabled). Users can no longer write is_admin, is_verified,
     restricted_at, restricted_reason, state_verified, state_code, or
     referral_earnings_total on their own row.
   - `picks`: INSERT narrowed to the columns the post-a-pick screen supplies
     (UPDATE was already limited to unlocked/pending picks by policy and stays
     table-wide for those rows).
   - `user_memberships`: UPDATE narrowed to the fields the wallet/plan screens
     refresh (plan, picks, billing fields). No insert/delete for end users.
   - `compliance_reviews`, `state_audit_log`: read-only for signed-in users
     (admin visibility still comes from the read policies).
   - `state_eligibility`, `platform_settings`, `creator_fund`, `payout_requests`:
     write access removed for end users; these change only through admin RPCs,
     the eligibility engine, and server-side ledger functions.
   - `follows`: unchanged (RLS already limits deletes to the owner's rows).

3. Security
   - Removes the ability of a restricted user to un-restrict themselves, a
     normal user to promote themselves to admin, or any client to write
     compliance/eligibility state directly. RLS policies are unchanged.
   - service_role privileges untouched (edge functions and the eligibility
     engine keep full access).

4. Notes
   - Signups insert profiles with an explicit is_admin value in one code path;
     that field is being removed from the insert so the narrowed INSERT grant
     accepts it (omitted columns take their defaults).
*/

-- profiles: narrow direct writes to exactly what the app's screens use
REVOKE INSERT, UPDATE, DELETE ON profiles FROM authenticated;
GRANT INSERT (user_id, username, email, first_name, last_name, date_of_birth, bio, state_code)
  ON profiles TO authenticated;
GRANT UPDATE (avatar_url, subscription_price, subscription_bio, is_creator_enabled)
  ON profiles TO authenticated;

-- picks: insert-scoped to posted-pick fields (edits keep the existing update grant)
GRANT INSERT (user_id, username, sport_key, sport_name, game_id, event_id,
              away_team, home_team, market, selection, line, odds, season, week, units)
  ON picks TO authenticated;

-- user_memberships: plan refresh fields only
REVOKE INSERT, UPDATE, DELETE ON user_memberships FROM authenticated;
GRANT UPDATE (picks_remaining, next_refresh, plan_tier, billing_type, price,
              picks_per_week, pending_plan_change, started_at, payment_status)
  ON user_memberships TO authenticated;

-- compliance and eligibility state: read-only direct access for end users
REVOKE INSERT, UPDATE, DELETE ON compliance_reviews FROM authenticated;
GRANT SELECT ON compliance_reviews TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON state_audit_log FROM authenticated;
GRANT SELECT ON state_audit_log TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON state_eligibility FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON platform_settings FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON creator_fund FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON payout_requests FROM authenticated;