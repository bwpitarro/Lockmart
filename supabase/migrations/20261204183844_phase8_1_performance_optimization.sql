/*
# Phase 8.1 — Platform performance and scalability optimization

1. Purpose
LockMart pages currently download the entire `picks` table to the browser to
compute leaderboard records in JavaScript. This migration moves that
aggregation into the database and adds the indexes future growth needs.

2. New Function
- `get_leaderboard(p_sport text, p_season int, p_min_picks int)`: aggregates
  picks per username in SQL (wins, losses, pushes, graded count, units,
  streak, composite score, volume bonus) and returns rows sorted by score.
  Replicates the client's `buildLeaderboard` math exactly, including the
  American-odds unit calculation, the 15-point capped volume bonus, and the
  streak logic.
  - SECURITY INVOKER so RLS on picks still applies.
  - Executable by `authenticated` only.

3. New Indexes (all additive, no table rewrites)
- picks(user_id, result), picks(submitted_at), picks(event_id)
- unlocked_picks(pick_id)
- subscription_period_fees(stripe_invoice_id) — Stripe webhook idempotency lookups
- stripe_events(created_at) — admin health checks
- grading_runs(status, started_at DESC) — health dashboard latest runs
- creator_subscriptions(creator_id) — subscriber counts
- transactions(user_id, created_at DESC) — wallet history sort
- creator_earnings(user_id, created_at DESC) — earnings history sort
- payout_requests(creator_id), payout_requests(status)
- games(commence_time) — upcoming-games listings
- notifications(user_id, created_at DESC) — notification dropdown

4. Security
- `GRANT EXECUTE ON FUNCTION get_leaderboard TO authenticated;`
- `REVOKE EXECUTE ON FUNCTION get_leaderboard FROM PUBLIC, anon;`

5. Notes
- Idempotent: `CREATE OR REPLACE FUNCTION`, `IF NOT EXISTS` on indexes.
- No data is modified. No columns added or removed. Historical records are
  preserved in full.
*/

CREATE OR REPLACE FUNCTION get_leaderboard(p_sport text DEFAULT 'all', p_season int DEFAULT NULL, p_min_picks int DEFAULT 0)
RETURNS TABLE (
  username text,
  wins bigint,
  losses bigint,
  pushes bigint,
  total bigint,
  win_pct numeric,
  units numeric,
  volume_bonus numeric,
  score numeric,
  streak int,
  streak_type text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH per_pick AS (
    SELECT
      p.username,
      p.result,
      p.submitted_at,
      p.odds,
      p.units AS pick_units,
      CASE
        WHEN p.result = 'WIN' AND p.odds ~ '^[+-]?[0-9]+(\.[0-9]+)?$' THEN
          (CASE WHEN p.odds::numeric > 0 THEN p.odds::numeric / 100 ELSE 100 / abs(p.odds::numeric) END)
          * COALESCE(p.units, 1)
        WHEN p.result = 'LOSS' AND p.odds ~ '^[+-]?[0-9]+(\.[0-9]+)?$' THEN
          (CASE WHEN p.odds::numeric > 0 THEN -1 ELSE -(100 / abs(p.odds::numeric)) END)
          * COALESCE(p.units, 1)
        WHEN p.result = 'WIN' THEN COALESCE(p.units, 1)::numeric
        WHEN p.result = 'LOSS' THEN -COALESCE(p.units, 1)::numeric
        ELSE 0::numeric
      END AS pick_unit_delta
    FROM picks p
    WHERE (p_sport = 'all' OR p.sport_key = p_sport)
      AND (p_season IS NULL OR p.season = p_season)
  ),
  graded AS (
    SELECT username, result, submitted_at,
           row_number() OVER (PARTITION BY username ORDER BY submitted_at DESC) AS rn,
           count(*) OVER (PARTITION BY username) AS graded_cnt,
           min(result::text) OVER (PARTITION BY username) AS dummy
    FROM per_pick
    WHERE result IN ('WIN','LOSS')
  ),
  streaks AS (
    SELECT username,
           count(*)::int AS streak_count,
           max(result) AS latest_result
    FROM graded g
    WHERE rn <= (
      SELECT g2.rn FROM graded g2
      WHERE g2.username = g.username
        AND g2.rn > 1
        AND g2.result <> (SELECT g3.result FROM graded g3 WHERE g3.username = g.username AND g3.rn = 1)
      UNION ALL SELECT 1 WHERE EXISTS (SELECT 1 FROM graded g4 WHERE g4.username = g.username AND g4.rn = 1)
      LIMIT 1
    )
    GROUP BY username
  ),
  per_user AS (
    SELECT
      pp.username,
      count(*) FILTER (WHERE pp.result = 'WIN') AS wins,
      count(*) FILTER (WHERE pp.result = 'LOSS') AS losses,
      count(*) FILTER (WHERE pp.result = 'PUSH') AS pushes,
      count(*) FILTER (WHERE pp.result IN ('WIN','LOSS','PUSH')) AS total,
      sum(pp.pick_unit_delta) AS units
    FROM per_pick pp
    GROUP BY pp.username
  )
  SELECT
    pu.username,
    pu.wins,
    pu.losses,
    pu.pushes,
    pu.total,
    CASE WHEN pu.wins + pu.losses > 0
      THEN round(pu.wins::numeric * 100 / (pu.wins + pu.losses), 1) ELSE 0 END AS win_pct,
    round(COALESCE(pu.units, 0), 1) AS units,
    round(15 * (1 - exp(-pu.total::numeric / 20)), 1) AS volume_bonus,
    round(COALESCE(pu.units, 0) + 15 * (1 - exp(-pu.total::numeric / 20)), 1) AS score,
    COALESCE(s.streak_count, 0) AS streak,
    COALESCE(s.latest_result, 'none') AS streak_type
  FROM per_user pu
  LEFT JOIN streaks s ON s.username = pu.username
  WHERE pu.wins + pu.losses + pu.pushes >= p_min_picks
  ORDER BY score DESC, units DESC, win_pct DESC, wins DESC;
$$;

CREATE INDEX IF NOT EXISTS idx_picks_result_user ON public.picks (user_id, result);
CREATE INDEX IF NOT EXISTS idx_picks_submitted_at ON public.picks (submitted_at);
CREATE INDEX IF NOT EXISTS idx_picks_event_id ON public.picks (event_id);
CREATE INDEX IF NOT EXISTS idx_unlocked_picks_pick_id ON public.unlocked_picks (pick_id);
CREATE INDEX IF NOT EXISTS idx_subscription_fees_stripe_inv ON public.subscription_period_fees (stripe_invoice_id);
CREATE INDEX IF NOT EXISTS idx_stripe_events_created ON public.stripe_events (created_at);
CREATE INDEX IF NOT EXISTS idx_grading_runs_status_started ON public.grading_runs (status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_subscriptions_creator ON public.creator_subscriptions (creator_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON public.transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_earnings_user_created ON public.creator_earnings (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_requests_creator ON public.payout_requests (creator_id);
CREATE INDEX IF NOT EXISTS idx_payout_requests_status ON public.payout_requests (status);
CREATE INDEX IF NOT EXISTS idx_games_commence ON public.games (commence_time);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications (user_id, created_at DESC);

REVOKE EXECUTE ON FUNCTION get_leaderboard FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_leaderboard TO authenticated;
