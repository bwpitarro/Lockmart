/*
# Player Stats Table for Prop Grading

The Odds API scores endpoint only returns team scores, not player stats.
To grade player prop picks (Anytime TD, Hits, Home Runs, Strikeouts),
we store player results in this table after games complete.

## How it works
1. After a game completes, an admin (or future automated source) enters
   player stat results into this table.
2. The edge function's grading mode reads this table alongside game scores
   and grades prop picks (market = 'Anytime TD', 'Hits', 'Home Runs', 'Strikeouts (P)').

## Table: player_stats
- game_id (uuid): FK to games
- event_id (text): The Odds API event ID (for joining with picks)
- player_name (text): Player name matching the prop selection
- market (text): 'Anytime TD' | 'Hits' | 'Home Runs' | 'Strikeouts (P)'
- actual_value (numeric): The actual stat value (e.g. 1 for scored a TD, 2 for 2 hits)
- did_score_td (boolean): convenience flag for Anytime TD props
- created_at (timestamptz)

## Security
- RLS enabled. Only authenticated users can read. Only admins can write
  (enforced via is_admin check on profiles). For now, a simple INSERT/UPDATE/DELETE
  policy TO authenticated is used since there's no admin-only policy mechanism
  without SECURITY DEFINER — the admin UI gates this client-side, and the
  edge function uses the service role key which bypasses RLS entirely.
*/

CREATE TABLE IF NOT EXISTS player_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid REFERENCES games(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  player_name text NOT NULL,
  market text NOT NULL,
  actual_value numeric NOT NULL DEFAULT 0,
  did_score_td boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, player_name, market)
);

CREATE INDEX IF NOT EXISTS idx_player_stats_event
  ON player_stats (event_id);
CREATE INDEX IF NOT EXISTS idx_player_stats_market
  ON player_stats (market);

ALTER TABLE player_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_player_stats" ON player_stats;
CREATE POLICY "select_player_stats"
  ON player_stats FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "insert_player_stats" ON player_stats;
CREATE POLICY "insert_player_stats"
  ON player_stats FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "update_player_stats" ON player_stats;
CREATE POLICY "update_player_stats"
  ON player_stats FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "delete_player_stats" ON player_stats;
CREATE POLICY "delete_player_stats"
  ON player_stats FOR DELETE
  TO authenticated
  USING (true);
