/*
# Phase 1 follow-up — revoke leftover anon write privileges on money tables

## 1. Overview
Defense-in-depth cleanup after the Phase 1 lockdown. The anon role still held
table-level INSERT/UPDATE/DELETE privileges on financial tables. No RLS policy ever
allowed anon writes, so this was not exploitable, but the privileges should not exist.

## 2. Changes
- Revoke INSERT, UPDATE, DELETE from anon on: creator_earnings, transactions,
  unlocked_picks, creator_payouts, creator_subscriptions, pick_credit_accounts,
  pick_credit_purchases, creator_fund, state_eligibility, picks, games.
- Revoke UPDATE/DELETE from authenticated on tables where owners only ever need
  SELECT (picks keep owner UPDATE for pick editing; games keep insert via app flow).

## 3. Security
Privilege revocation only — no policy changes, no data changes.
*/

REVOKE INSERT, UPDATE, DELETE ON creator_earnings FROM anon;
REVOKE INSERT, UPDATE, DELETE ON transactions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON unlocked_picks FROM anon;
REVOKE INSERT, UPDATE, DELETE ON creator_payouts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON creator_subscriptions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON pick_credit_accounts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON pick_credit_purchases FROM anon;
REVOKE INSERT, UPDATE, DELETE ON creator_fund FROM anon;
REVOKE INSERT, UPDATE, DELETE ON state_eligibility FROM anon;
REVOKE INSERT, UPDATE, DELETE ON picks FROM anon;
REVOKE INSERT, UPDATE, DELETE ON games FROM anon;

REVOKE UPDATE, DELETE ON creator_earnings FROM authenticated;
REVOKE UPDATE, DELETE ON transactions FROM authenticated;
REVOKE DELETE ON unlocked_picks FROM authenticated;
REVOKE UPDATE, DELETE ON creator_payouts FROM authenticated;
REVOKE DELETE ON pick_credit_purchases FROM authenticated;
