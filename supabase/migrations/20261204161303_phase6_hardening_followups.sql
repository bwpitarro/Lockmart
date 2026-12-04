/*
# Phase 6 security hardening follow-ups

1. Purpose
- Close the two remaining grant-layer findings from the Phase 6 audit that were
  deferred from the earlier `phase6_security_hardening` migration.

2. Changes
- `unlocked_picks`: revoke TRUNCATE from anon + authenticated (clients must never
  be able to truncate the unlock ledger). SELECT and the existing ownership
  policies are untouched, so unlock history still reads exactly as before.
- `admin_grading_dashboard` view: revoke INSERT/UPDATE/DELETE from anon +
  authenticated. The view is read-only for the admin UI; no client role should be
  able to write through it. SELECT grants are unchanged.

3. Security
- Pure privilege reductions. No policies, columns, or data are modified. RLS and
  existing SELECT grants are untouched, so all app read paths keep working.
*/

REVOKE TRUNCATE ON TABLE public.unlocked_picks FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.admin_grading_dashboard FROM anon, authenticated;
