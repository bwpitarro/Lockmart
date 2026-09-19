/*
# Add units column to picks table

1. Modified Tables
- `picks`: Added `units` column (integer, not null, default 1).
  - Represents the user's confidence level from 1 (lowest) to 5 (highest).
  - Used as a multiplier in unit calculations for leaderboard and player stats.
  - Existing picks default to 1 unit.
2. Security
- No RLS changes. Existing policies remain intact.
3. Notes
- A CHECK constraint ensures units must be between 1 and 5.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'picks' AND column_name = 'units'
  ) THEN
    ALTER TABLE picks ADD COLUMN units integer NOT NULL DEFAULT 1;
    ALTER TABLE picks ADD CONSTRAINT picks_units_check CHECK (units >= 1 AND units <= 5);
  END IF;
END $$;