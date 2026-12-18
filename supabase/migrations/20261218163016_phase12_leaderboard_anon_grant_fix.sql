/*
# Restore public (anon) access to the leaderboard function

1. Purpose
   Phase 11's leaderboard migration revoked EXECUTE from anon while re-locking the
   function. That broke the public homepage leaderboard, which calls
   `get_leaderboard` as an anonymous visitor (401 permission denied).

2. Fix
   Re-grant EXECUTE on `get_leaderboard(text, integer, integer)` to `anon`.
   This restores the deliberate Phase 8 grant (`phase8_3_leaderboard_anon_grant`):
   the leaderboard is intentionally public, read-only, aggregated data with no
   personal information — usernames and graded records only.

3. Security
   - No policy, table, or function-body changes. EXECUTE for authenticated remains.
*/

GRANT EXECUTE ON FUNCTION public.get_leaderboard(text, integer, integer) TO anon;
