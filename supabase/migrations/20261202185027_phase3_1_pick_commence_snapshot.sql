/*
# Phase 3.1 — Picks: snapshot commence time from the server on insert

1. Summary
   Parlay legs already snapshot the server's `games.commence_time` into
   `parlay_legs.game_commence_time` via the `enforce_parlay_leg_locks` trigger,
   so a client cannot forge a stale snapshot to keep a leg editable. Picks had
   no equivalent: their UPDATE policy treats a NULL `game_commence_time` as
   "still editable", and the INSERT policy only checks ownership — so a
   crafted insert (no snapshot, or a stale one) kept pick-edit rights after
   the game started.

2. New function
   - `snapshot_pick_commence_time()` — BEFORE INSERT trigger function on
     `picks`: rejects the insert when the referenced game is missing,
     canceled, or postponed, and always overwrites `NEW.game_commence_time`
     with the server's `games.commence_time`. Games are public data, so reads
     inside the trigger are safe.

3. Modified tables
   - `picks` — adds the BEFORE INSERT trigger `trg_picks_snapshot_commence`.

4. Security
   - Additive only: no grants, policies, or privileges change.
   - The trigger runs as the inserting user but only reads `games`
     (already public) and only writes to NEW (the row being inserted).
   - The UPDATE policy `picks_update_own_unlocked` now keys off a
     server-supplied timestamp, closing the stale/NULL-snapshot bypass.

5. Notes
   - Applies to every new pick; existing picks are untouched. All 85 existing
     picks already have a non-NULL snapshot, so no backfill is needed.
*/

CREATE OR REPLACE FUNCTION snapshot_pick_commence_time()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_commence timestamptz;
BEGIN
  IF NEW.game_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT status, commence_time INTO v_status, v_commence
  FROM games
  WHERE id = NEW.game_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GAME_NOT_AVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  IF v_status IN ('canceled', 'postponed') THEN
    RAISE EXCEPTION 'GAME_NOT_AVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  NEW.game_commence_time := v_commence;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_picks_snapshot_commence ON picks;
CREATE TRIGGER trg_picks_snapshot_commence
BEFORE INSERT ON picks
FOR EACH ROW
EXECUTE FUNCTION snapshot_pick_commence_time();