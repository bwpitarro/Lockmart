/*
# Phase 8.3 (rev 2) — Add get_pick_seasons for leaderboard season filter

1. Purpose
The leaderboard page's SEASON dropdown previously derived its options from
the full picks table in the browser. With aggregation moved server-side, the
page needs a cheap way to list seasons.

2. New Function
- `get_pick_seasons()`: returns distinct seasons present in picks, newest
  first. SECURITY INVOKER (respect RLS), STABLE. Granted to anon (public
  homepage/leaderboard) and authenticated.

3. Security
- REVOKE from PUBLIC; GRANT EXECUTE to anon, authenticated.
*/

CREATE OR REPLACE FUNCTION get_pick_seasons()
RETURNS TABLE (season int)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT season FROM picks ORDER BY season DESC;
$$;

REVOKE EXECUTE ON FUNCTION get_pick_seasons() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_pick_seasons() TO anon, authenticated;

GRANT EXECUTE ON FUNCTION get_leaderboard(text, int, int) TO anon;
