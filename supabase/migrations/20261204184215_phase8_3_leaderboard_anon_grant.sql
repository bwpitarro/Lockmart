/*
# Phase 8.3 (rev 3) — Add get_dashboard_rankings for the member dashboard

1. Purpose
The member dashboard downloaded the entire picks table on every visit to
compute (a) the top handicapper by win % (min 5 decided picks) and (b) the
signed-in member's leaderboard rank out of total handicappers. This RPC does
both server-side.

2. New Function
- `get_dashboard_rankings()`: returns one jsonb:
  { top: { username, win_pct } | null, my_rank: int | null, total_players: int }
  - top: highest win % among usernames with >= 5 decided picks (WIN/LOSS),
    matching the dashboard's previous client logic.
  - my_rank / total_players: based on the same get_leaderboard composite
    score ordering (1-indexed).
  SECURITY INVOKER (RLS on picks applies). STABLE.
  Granted to authenticated only.

3. Security
- REVOKE from PUBLIC, anon; GRANT EXECUTE to authenticated.
*/

CREATE OR REPLACE FUNCTION get_dashboard_rankings()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_username text;
  v_result jsonb;
  v_top record;
  v_lb_rows int;
BEGIN
  SELECT p.username INTO v_username FROM profiles p WHERE p.user_id = auth.uid();

  SELECT pu.username, pu.win_pct INTO v_top
  FROM (
    SELECT username,
           count(*) FILTER (WHERE result IN ('WIN','LOSS')) AS decided,
           CASE WHEN count(*) FILTER (WHERE result IN ('WIN','LOSS')) > 0
             THEN count(*) FILTER (WHERE result = 'WIN')::numeric * 100
                  / count(*) FILTER (WHERE result IN ('WIN','LOSS'))
             ELSE 0 END AS win_pct
    FROM picks
    GROUP BY username
    HAVING count(*) FILTER (WHERE result IN ('WIN','LOSS')) >= 5
  ) pu
  ORDER BY pu.win_pct DESC
  LIMIT 1;

  SELECT count(*) INTO v_lb_rows FROM get_leaderboard('all', NULL, 0);

  SELECT jsonb_build_object(
    'top', CASE WHEN v_top IS NULL THEN NULL
      ELSE jsonb_build_object('username', v_top.username, 'win_pct', round(v_top.win_pct, 1)) END,
    'my_rank', (
      SELECT rank_pos FROM (
        SELECT username, row_number() OVER (ORDER BY score DESC, units DESC, win_pct DESC, wins DESC) AS rank_pos
        FROM get_leaderboard('all', NULL, 0)
      ) ranked WHERE ranked.username = v_username
    ),
    'total_players', v_lb_rows
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION get_dashboard_rankings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_dashboard_rankings() TO authenticated;
