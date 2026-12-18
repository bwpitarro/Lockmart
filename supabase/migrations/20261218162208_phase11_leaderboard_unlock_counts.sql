/*
# Add unlocks_earned to get_leaderboard

1. Purpose
   The new Creators discovery page displays how many times each handicapper's picks
   have been unlocked by other users. The leaderboard RPC previously had no unlock
   data, so the page would always show 0. This migration adds a per-username unlock
   count as an additional return column. Postgres cannot alter a function's return
   type in place, so the old function signature is dropped and recreated with the
   identical signature plus one new return column.

2. Modified Functions
   - `get_leaderboard(p_sport, p_season, p_min_picks)`: return columns now include
     `unlocks_earned bigint` — the number of unlocked_picks rows where the pick or
     parlay belongs to that username AND the unlocker is a different user
     (self-unlocks never count as demand for a creator's work).
   - All existing return columns, ordering, and filters are byte-for-byte unchanged.

3. Security
   - SECURITY DEFINER with `SET search_path = public` (unchanged from prior version).
   - EXECUTE grants re-asserted in the same migration so the recreation can't drop them:
     EXECUTE for authenticated (the app's read path); EXECUTE revoked from anon/PUBLIC
     (consistent with prior lock-down of this function).

4. Data Safety
   - No tables are created, dropped, or altered. Purely a function replacement.
*/

DROP FUNCTION IF EXISTS public.get_leaderboard(text, integer, integer);

CREATE FUNCTION public.get_leaderboard(
  p_sport text DEFAULT 'all',
  p_season integer DEFAULT NULL,
  p_min_picks integer DEFAULT 0
)
RETURNS TABLE(
  username text,
  wins bigint,
  losses bigint,
  pushes bigint,
  total bigint,
  win_pct numeric,
  units numeric,
  volume_bonus numeric,
  score numeric,
  streak integer,
  streak_type text,
  unlocks_earned bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH per_pick AS (
    SELECT p.username, p.result, p.submitted_at, p.odds, p.units AS pick_units,
      CASE
        WHEN p.result = 'WIN' AND p.odds ~ '^[+-]?[0-9]+(\.[0-9]+)?$' THEN
          (CASE WHEN p.odds::numeric > 0 THEN p.odds::numeric / 100 ELSE 100 / abs(p.odds::numeric) END) * COALESCE(p.units, 1)
        WHEN p.result = 'LOSS' AND p.odds ~ '^[+-]?[0-9]+(\.[0-9]+)?$' THEN
          (CASE WHEN p.odds::numeric > 0 THEN -1 ELSE -(100 / abs(p.odds::numeric)) END) * COALESCE(p.units, 1)
        WHEN p.result = 'WIN' THEN COALESCE(p.units, 1)::numeric
        WHEN p.result = 'LOSS' THEN -COALESCE(p.units, 1)::numeric
        ELSE 0::numeric
      END AS pick_unit_delta
    FROM picks p
    WHERE (p_sport = 'all' OR p.sport_key = p_sport)
      AND (p_season IS NULL OR p.season = p_season)
  ),
  ranked AS (
    SELECT username, result, submitted_at,
           row_number() OVER (PARTITION BY username ORDER BY submitted_at DESC) AS rn
    FROM per_pick WHERE result IN ('WIN','LOSS')
  ),
  grp AS (
    SELECT username, result, rn,
           rn - row_number() OVER (PARTITION BY username, result ORDER BY rn) AS grp_id
    FROM ranked
  ),
  latest_streak AS (
    SELECT username, result, count(*)::int AS streak_len
    FROM grp
    GROUP BY username, result, grp_id
    HAVING count(*) FILTER (WHERE rn = 1) > 0
  ),
  per_user AS (
    SELECT pp.username,
      count(*) FILTER (WHERE pp.result = 'WIN') AS wins,
      count(*) FILTER (WHERE pp.result = 'LOSS') AS losses,
      count(*) FILTER (WHERE pp.result = 'PUSH') AS pushes,
      count(*) FILTER (WHERE pp.result IN ('WIN','LOSS','PUSH')) AS total,
      sum(pp.pick_unit_delta) AS units
    FROM per_pick pp
    GROUP BY pp.username
  ),
  unlock_counts AS (
    SELECT p.username AS creator_username,
           count(up.id)::bigint AS unlocks_earned
    FROM unlocked_picks up
    JOIN picks p ON p.id = up.pick_id
    WHERE up.user_id <> p.user_id
    GROUP BY p.username
    UNION ALL
    SELECT pa.username,
           count(up.id)::bigint
    FROM unlocked_picks up
    JOIN parlays pa ON pa.id = up.parlay_id
    WHERE up.user_id <> pa.user_id
    GROUP BY pa.username
  ),
  unlock_totals AS (
    SELECT creator_username, sum(unlocks_earned)::bigint AS unlocks_earned
    FROM unlock_counts
    GROUP BY creator_username
  )
  SELECT pu.username, pu.wins, pu.losses, pu.pushes, pu.total,
    CASE WHEN pu.wins + pu.losses > 0 THEN round(pu.wins::numeric * 100 / (pu.wins + pu.losses), 1) ELSE 0 END,
    round(COALESCE(pu.units, 0), 1),
    round(15 * (1 - exp(-pu.total::numeric / 20)), 1),
    round(COALESCE(pu.units, 0) + 15 * (1 - exp(-pu.total::numeric / 20)), 1),
    COALESCE(ls.streak_len, 0),
    COALESCE(ls.result, 'none'),
    COALESCE(ut.unlocks_earned, 0)
  FROM per_user pu
  LEFT JOIN latest_streak ls ON ls.username = pu.username
  LEFT JOIN unlock_totals ut ON ut.creator_username = pu.username
  WHERE pu.wins + pu.losses + pu.pushes >= p_min_picks
  ORDER BY 9 DESC, 7 DESC, 6 DESC, 4 DESC;
$$;

REVOKE EXECUTE ON FUNCTION public.get_leaderboard(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(text, integer, integer) TO authenticated;
