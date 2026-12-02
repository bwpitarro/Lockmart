/*
# Phase 1 follow-up 2 — finish the lockdown gap

## 1. Overview
Closes the remaining grant gaps found on verification:
- profiles: authenticated still had table-level DELETE; anon still had INSERT/UPDATE/DELETE.
- unlocked_picks: authenticated still had table-level UPDATE (now unused).
- creator_fund: re-assert the anon revoke and note the remaining authenticated
  INSERT/UPDATE/DELETE is intentionally guarded by admin-only RLS policies.

## 2. Security
Privilege revocation only — no policy or data changes.
*/

REVOKE INSERT, UPDATE, DELETE ON profiles FROM anon;
REVOKE DELETE ON profiles FROM authenticated;
REVOKE UPDATE ON unlocked_picks FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON creator_fund FROM anon;
REVOKE INSERT, UPDATE, DELETE ON pick_credit_accounts, pick_credit_purchases,
  creator_subscriptions, creator_payouts, unlocked_picks,
  creator_earnings, transactions FROM anon;
