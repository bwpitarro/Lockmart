/*
# Create parlays and parlay_legs tables

1. New Tables
- `parlays`: Stores parlay submissions. Each parlay belongs to a user and contains multiple legs.
  - id (uuid, PK)
  - user_id (uuid, FK to auth.users, defaults to auth.uid())
  - username (text, denormalized for display)
  - status (text: 'pending' | 'win' | 'loss' | 'push')
  - total_legs (int, number of legs in the parlay)
  - calculated_odds (text, combined American odds string)
  - sport_keys (text[], sports involved)
  - season (int)
  - week (int)
  - submitted_at (timestamptz)
  - share_url (text, for sharing)
  - locked (boolean, defaults false)

- `parlay_legs`: Individual legs within a parlay. Each leg references a game and a pick selection.
  - id (uuid, PK)
  - parlay_id (uuid, FK to parlays, CASCADE on delete)
  - user_id (uuid, FK to auth.users, defaults to auth.uid())
  - game_id (text, references the games table id or live event_id)
  - event_id (text, The Odds API event ID)
  - sport_key (text)
  - sport_name (text)
  - away_team (text)
  - home_team (text)
  - market (text: 'Spread' | 'Moneyline' | 'Total' | 'Anytime TD')
  - selection (text, team name or player name)
  - line (text, point spread or total line)
  - odds (text, American odds)
  - result (text: 'pending' | 'win' | 'loss' | 'push')
  - game_date (text)
  - game_time (text)
  - created_at (timestamptz)

2. Security
- Enable RLS on both tables.
- Owner-scoped CRUD: each authenticated user can only access their own parlays and parlay legs.
- user_id columns default to auth.uid() so inserts from the frontend succeed.
*/

CREATE TABLE IF NOT EXISTS parlays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  total_legs int NOT NULL DEFAULT 0,
  calculated_odds text NOT NULL DEFAULT '',
  sport_keys text[] NOT NULL DEFAULT '{}',
  season int NOT NULL DEFAULT 2026,
  week int NOT NULL DEFAULT 1,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  share_url text NOT NULL DEFAULT '',
  locked boolean NOT NULL DEFAULT false
);

ALTER TABLE parlays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_parlays" ON parlays;
CREATE POLICY "select_own_parlays" ON parlays FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_parlays" ON parlays;
CREATE POLICY "insert_own_parlays" ON parlays FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_parlays" ON parlays;
CREATE POLICY "update_own_parlays" ON parlays FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_parlays" ON parlays;
CREATE POLICY "delete_own_parlays" ON parlays FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS parlay_legs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parlay_id uuid NOT NULL REFERENCES parlays(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  game_id text NOT NULL DEFAULT '',
  event_id text NOT NULL DEFAULT '',
  sport_key text NOT NULL,
  sport_name text NOT NULL,
  away_team text NOT NULL,
  home_team text NOT NULL,
  market text NOT NULL,
  selection text NOT NULL,
  line text NOT NULL DEFAULT '',
  odds text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT 'pending',
  game_date text NOT NULL DEFAULT '',
  game_time text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE parlay_legs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_parlay_legs" ON parlay_legs;
CREATE POLICY "select_own_parlay_legs" ON parlay_legs FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_parlay_legs" ON parlay_legs;
CREATE POLICY "insert_own_parlay_legs" ON parlay_legs FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_parlay_legs" ON parlay_legs;
CREATE POLICY "update_own_parlay_legs" ON parlay_legs FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_parlay_legs" ON parlay_legs;
CREATE POLICY "delete_own_parlay_legs" ON parlay_legs FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_parlays_user_id ON parlays(user_id);
CREATE INDEX IF NOT EXISTS idx_parlay_legs_parlay_id ON parlay_legs(parlay_id);
CREATE INDEX IF NOT EXISTS idx_parlay_legs_user_id ON parlay_legs(user_id);
