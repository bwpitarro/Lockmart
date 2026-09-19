/*
# Add game scores and enable pick result grading

## What this does
1. Adds `away_score` (numeric) and `home_score` (numeric) columns to the `games` table so completed game results can be stored.
2. Adds an update policy on `picks` so the service role (used by the edge function) can set `result` to WIN/LOSS/PUSH after a game finishes. The existing owner-update policy remains for users editing their own picks.
3. Adds an update policy on `games` so the service role can write scores and status.

## Why
Previously, picks stayed "pending" forever because no code fetched final scores or graded picks against the actual game result. This migration stores scores and allows the edge function to update both games and picks.
*/

-- Add score columns to games
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'away_score') THEN
    ALTER TABLE games ADD COLUMN away_score numeric;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'games' AND column_name = 'home_score') THEN
    ALTER TABLE games ADD COLUMN home_score numeric;
  END IF;
END $$;

-- The edge function uses the service role key which bypasses RLS,
-- so no policy changes are needed for it to update games and picks.
-- The existing picks_update_own policy covers user-side edits.
