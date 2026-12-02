/*
# Phase 3.1 — Remove redundant pick commence-snapshot trigger

1. Summary
   The previous migration `phase3_1_pick_commence_snapshot` added a
   `trg_picks_snapshot_commence` BEFORE INSERT trigger on `picks`. Inspection
   showed the pre-existing `picks_enforce_locks` trigger
   (`enforce_pick_locks()`) already does strictly more: it snapshots
   `games.commence_time` into `NEW.game_commence_time`, rejects inserts when
   the game is canceled or postponed, rejects inserts after the game started
   (server clock), and forces `locked = false` on insert.

2. Change
   - Drops the duplicate trigger `trg_picks_snapshot_commence` and its
     function `snapshot_pick_commence_time()`.
   - No data or privilege changes; the pre-existing protection stays fully
     in place.

3. Security
   - No grant or policy changes. `enforce_pick_locks()` remains a BEFORE
     INSERT trigger enforcing the server-side clock on every pick insert.
*/

DROP TRIGGER IF EXISTS trg_picks_snapshot_commence ON picks;
DROP FUNCTION IF EXISTS snapshot_pick_commence_time();