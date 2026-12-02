/*
# Phase 4 Security Hardening — Profile Privilege Column Lockdown

## 1. Plain-English explanation

During the Phase 4 security review it was found that the `authenticated` role held
table-level INSERT on `profiles`, which includes the `is_admin` and `is_verified`
columns. A malicious client calling the Data API directly (bypassing the app UI)
could register itself as an administrator, and administrators hold payout approval
powers — so this directly threatens the financial controls Phase 4 introduced.

This migration removes the ability of ordinary users to ever write those columns:

- UPDATE on `profiles` was already column-restricted (privilege columns were not
  updatable). This migration keeps that and additionally restricts INSERT.
- INSERT is narrowed to only the columns the sign-up flow actually writes.
  `is_admin` and `is_verified` fall back to their server-side defaults (false)
  and can only ever be changed by privileged server-side code.

No data is read or written by this migration; it is purely a privilege change.

## 2. Security changes

- `REVOKE INSERT ON profiles FROM authenticated;`
- `GRANT INSERT (user_id, username, email, first_name, last_name, date_of_birth, bio)`
  ON profiles TO authenticated;` — the exact column list used by the app's
  sign-up flow.
- `next_wednesday_refresh` gets a fixed `search_path` (advisor finding), making it
  immune to search-path hijacking.

## 3. Important notes

- Existing rows are untouched.
- The app's sign-up insert omits `is_admin`/`is_verified`, so it continues to work
  unchanged; those columns take their defaults.
- Admin grants remain a server-side operation (service role / SQL editor only).
*/

REVOKE INSERT ON public.profiles FROM authenticated;

GRANT INSERT (user_id, username, email, first_name, last_name, date_of_birth, bio)
ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.next_wednesday_refresh()
RETURNS timestamptz
LANGUAGE sql
SET search_path = public
AS $$
  SELECT (date_trunc('week', now()) + interval '9 days')::timestamptz;
$$;