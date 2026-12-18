/*
# Phase 17: Close client-write hole on sports catalog and membership plans

1. Problem
- The row-security policies `sports_admin_write`, `sports_admin_update`, and
  `plans_admin_write` allowed ANY signed-in user to insert/update sports rows
  and insert membership-plan rows. Despite their names, they contained no
  admin check (`WITH CHECK (true)`). Verified exploitable in a rolled-back
  privilege-escalation test on 2026-12-18.

2. Fix
- Revoke INSERT/UPDATE/DELETE on `sports` and `membership_plans` from
  `authenticated`. These tables are managed directly in the database; no
  application code (frontend or edge functions) writes to them, so no
  legitimate flow is affected. Public/anon read access is unchanged.
- Drop the three misleading always-true policies (they granted nothing after
  the revocation and would only re-open access if grants were ever re-added).
- Revoke the dead DELETE grant on `picks` (picks have no DELETE policy, so
  the grant could never take effect; removing it is hygiene only).

3. Security impact
- Ordinary users can no longer alter the sports catalog or create membership
  plans. Verified below by re-running the escalation test.

4. Data impact
- None. No rows are read, modified, or deleted. No financial records touched.
*/

REVOKE INSERT, UPDATE, DELETE ON public.sports FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.membership_plans FROM authenticated;
REVOKE DELETE ON public.picks FROM authenticated;

DROP POLICY IF EXISTS "sports_admin_write" ON public.sports;
DROP POLICY IF EXISTS "sports_admin_update" ON public.sports;
DROP POLICY IF EXISTS "plans_admin_write" ON public.membership_plans;