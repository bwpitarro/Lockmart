/*
# Make parlays publicly visible and unlockable

1. RLS Changes
   - parlays: Change SELECT policy from owner-only to all authenticated users (so profiles and feeds can show other users' parlays).
   - parlay_legs: Same — allow all authenticated users to SELECT.
   - Insert/update/delete remain owner-only on both tables.

2. Schema Changes
   - unlocked_picks: Add nullable `parlay_id` column (uuid) so the same unlock table can track both pick unlocks and parlay unlocks.
   - Add a CHECK constraint: at least one of pick_id or parlay_id must be non-null (a user unlocks either a pick or a parlay, not neither).
   - Add a unique index on (user_id, parlay_id) to prevent duplicate parlay unlocks, mirroring the existing unique constraint on (user_id, pick_id).

3. Notes
   - pick_id remains NOT NULL for backward compatibility with existing rows; new parlay unlocks will set pick_id to a sentinel? No — pick_id is NOT NULL, so we relax it to nullable.
   - Existing unlocked_picks rows are unaffected.
*/

-- Relax pick_id to nullable so parlay-only unlocks can have pick_id = null
ALTER TABLE unlocked_picks ALTER COLUMN pick_id DROP NOT NULL;

-- Add parlay_id column
ALTER TABLE unlocked_picks ADD COLUMN IF NOT EXISTS parlay_id uuid;

-- Ensure at least one target is set
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'unlocked_picks_target_check'
  ) THEN
    ALTER TABLE unlocked_picks
      ADD CONSTRAINT unlocked_picks_target_check
      CHECK (pick_id IS NOT NULL OR parlay_id IS NOT NULL);
  END IF;
END $$;

-- Unique index to prevent duplicate parlay unlocks per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_unlocked_picks_user_parlay
  ON unlocked_picks (user_id, parlay_id)
  WHERE parlay_id IS NOT NULL;

-- Make parlays SELECT visible to all authenticated users
DROP POLICY IF EXISTS "select_own_parlays" ON parlays;
CREATE POLICY "select_all_parlays" ON parlays FOR SELECT
  TO authenticated USING (true);

-- Make parlay_legs SELECT visible to all authenticated users
DROP POLICY IF EXISTS "select_own_parlay_legs" ON parlay_legs;
CREATE POLICY "select_all_parlay_legs" ON parlay_legs FOR SELECT
  TO authenticated USING (true);

-- Allow authenticated users to insert unlocked_picks rows for parlays they unlock
-- (existing insert policy may be owner-scoped; ensure it allows inserts)
DROP POLICY IF EXISTS "insert_own_unlocked_picks" ON unlocked_picks;
CREATE POLICY "insert_own_unlocked_picks" ON unlocked_picks FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "select_own_unlocked_picks" ON unlocked_picks;
CREATE POLICY "select_own_unlocked_picks" ON unlocked_picks FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
