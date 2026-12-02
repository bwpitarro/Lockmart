/*
# Phase 3 — Pick Integrity, Game Locking & Grading Audit Trail

## 1. Overview
Hardens the existing sports-data, pick-submission, and grading systems without
rebuilding them. All enforcement lives in the database; the browser cannot bypass it.

## 2. New Tables
- `pick_grading_history` — one row per grading action or correction: pick or parlay leg,
  old result, new result, source, who graded, reason, timestamp. Historical grading
  decisions are never silently overwritten.
- `admin_game_actions` — audit trail for administrative game-status changes
  (postponed/canceled/etc.) with the admin, old status, new status, and reason.

## 3. Modified Tables (additive only)
- `picks`: new columns
  - `game_commence_time timestamptz` — server-side snapshot of the game's start time
    taken at submission; locking uses this snapshot so a later API schedule change can
    never "reopen" a game that already started.
  - `graded_at timestamptz`, `grading_source text` — when and how the pick was graded.
  - `voided boolean DEFAULT false` — set when a game is canceled (pick neither wins nor loses).
- `games`: new columns `score_source text`, `score_updated_at timestamptz` — provenance
  of recorded final scores.
- `parlay_legs`: new column `game_commence_time timestamptz` (same snapshot semantics).

## 4. New Functions
- `sync_games_from_api(p_games jsonb)` — service-role only. Upserts games keyed on the
  Odds API event id: updates odds only when the API provides them (never blanks valid
  stored odds), refreshes the start time ONLY while the game has not started, never
  downgrades a completed game, and sets `locked` on picks whose game has started.
- `admin_set_game_status(p_game_id, p_status, p_reason)` — admin-only (checked inside
  via auth.uid()). Records old/new status + reason. Canceling a game voids its pending
  picks (with history rows); it never grades them win/loss.
- `admin_correct_pick_result(p_pick_id, p_new_result, p_reason)` — admin-only. Records
  the old result, corrected result, admin id, timestamp, and reason in grading history.
  Ordinary users cannot call it and cannot update `result` (column revoked).
- `get_grading_history(p_pick_id)` — admin-only read of a pick's grading trail.

## 5. Triggers (the locking core)
- `picks_enforce_locks` (BEFORE INSERT on picks): rejects any pick whose game's
  snapshot start time is at or before the SERVER clock (browser clock is irrelevant),
  snapshots game_commence_time, rejects picks on canceled/postponed games, and rejects
  inserting under another user's identity.
- `parlay_legs_enforce_locks` (BEFORE INSERT on parlay_legs): same lock rule via the
  game's event id.
- `picks_block_graded_edit` (BEFORE UPDATE on picks): rejects edits that would alter the
  selection, line, odds, market, teams, user, submission time, or result of a locked or
  already-graded pick — even for the owner. Pre-lock edits by the owner are allowed and
  are normal column-level policy work.

## 6. Security Changes
- games: INSERT/UPDATE/DELETE revoked from authenticated (previously ANY signed-in user
  could change game times and scores). Sync and grading use service role; corrections
  use the admin functions.
- picks: UPDATE revoked at table level, re-granted only for (market, selection, line,
  odds, units); the update policy additionally requires the pick to be unlocked and its
  snapshot start time to be in the future. result/user_id/submitted_at/game_id are not
  client-writable.
- parlay_legs: UPDATE revoked from authenticated (grading only, via service role).
- pick_grading_history / admin_game_actions: service-role write; admin read via functions.

## 7. Notes
- Grading idempotency: the grading job only updates rows whose result is still 'pending'
  and writes a history row per actual grade, so duplicate grading runs cannot duplicate
  or flip results.
- Canceled games → picks become 'VOID' (excluded from records); postponed games stay
  'pending' until an official result exists.
*/
-- ============================================================
-- COLUMNS
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='picks' AND column_name='game_commence_time') THEN
    ALTER TABLE picks ADD COLUMN game_commence_time timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='picks' AND column_name='graded_at') THEN
    ALTER TABLE picks ADD COLUMN graded_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='picks' AND column_name='grading_source') THEN
    ALTER TABLE picks ADD COLUMN grading_source text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='picks' AND column_name='voided') THEN
    ALTER TABLE picks ADD COLUMN voided boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='games' AND column_name='score_source') THEN
    ALTER TABLE games ADD COLUMN score_source text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='games' AND column_name='score_updated_at') THEN
    ALTER TABLE games ADD COLUMN score_updated_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='parlay_legs' AND column_name='game_commence_time') THEN
    ALTER TABLE parlay_legs ADD COLUMN game_commence_time timestamptz;
  END IF;
END $$;

-- Backfill snapshots from the games table (additive; never touches results)
UPDATE picks p SET game_commence_time = g.commence_time
FROM games g WHERE g.id = p.game_id AND p.game_commence_time IS NULL;

-- Lock picks whose games already started (server clock)
UPDATE picks SET locked = true
WHERE locked = false AND game_commence_time IS NOT NULL AND game_commence_time <= now();

-- ============================================================
-- AUDIT TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS pick_grading_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_id uuid REFERENCES picks(id) ON DELETE CASCADE,
  parlay_leg_id uuid,
  old_result text,
  new_result text NOT NULL,
  source text NOT NULL DEFAULT 'odds_api',
  graded_by uuid,
  reason text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_grading_history_pick ON pick_grading_history(pick_id);

ALTER TABLE pick_grading_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON pick_grading_history TO service_role;

CREATE TABLE IF NOT EXISTS admin_game_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid REFERENCES games(id) ON DELETE CASCADE,
  admin_id uuid,
  action text NOT NULL,
  previous_status text,
  new_status text,
  reason text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_game_actions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON admin_game_actions TO service_role;

-- ============================================================
-- LOCK ENFORCEMENT TRIGGERS
-- ============================================================

CREATE OR REPLACE FUNCTION enforce_pick_locks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_commence timestamptz;
  v_status text;
BEGIN
  -- A signed-in user can only ever create their own picks (service role has no auth.uid())
  IF auth.uid() IS NOT NULL AND NEW.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF NEW.game_id IS NOT NULL THEN
    SELECT commence_time, status INTO v_commence, v_status FROM games WHERE id = NEW.game_id;
    IF v_commence IS NOT NULL THEN
      NEW.game_commence_time := v_commence;
      IF v_status IN ('canceled', 'postponed') THEN
        RAISE EXCEPTION 'GAME_NOT_AVAILABLE';
      END IF;
      -- Server-side clock only. A modified browser clock cannot bypass this.
      IF v_commence <= now() THEN
        RAISE EXCEPTION 'GAME_LOCKED';
      END IF;
      NEW.locked := false;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS picks_enforce_locks ON picks;
CREATE TRIGGER picks_enforce_locks
BEFORE INSERT ON picks
FOR EACH ROW EXECUTE FUNCTION enforce_pick_locks();

CREATE OR REPLACE FUNCTION enforce_parlay_leg_locks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_commence timestamptz;
  v_status text;
BEGIN
  IF auth.uid() IS NOT NULL AND (
    SELECT user_id FROM parlays WHERE id = NEW.parlay_id
  ) <> auth.uid() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF NEW.event_id IS NOT NULL THEN
    SELECT commence_time, status INTO v_commence, v_status FROM games WHERE event_id = NEW.event_id;
    IF v_commence IS NOT NULL THEN
      NEW.game_commence_time := v_commence;
      IF v_status IN ('canceled', 'postponed') THEN
        RAISE EXCEPTION 'GAME_NOT_AVAILABLE';
      END IF;
      IF v_commence <= now() THEN
        RAISE EXCEPTION 'GAME_LOCKED';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS parlay_legs_enforce_locks ON parlay_legs;
CREATE TRIGGER parlay_legs_enforce_locks
BEFORE INSERT ON parlay_legs
FOR EACH ROW EXECUTE FUNCTION enforce_parlay_leg_locks();

-- Immutable once locked or graded: selection/line/odds/market/teams/result cannot change
CREATE OR REPLACE FUNCTION block_graded_pick_edits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF (OLD.locked OR OLD.result <> 'pending' OR OLD.graded_at IS NOT NULL OR OLD.voided) THEN
    IF NEW.market IS DISTINCT FROM OLD.market
       OR NEW.selection IS DISTINCT FROM OLD.selection
       OR NEW.line IS DISTINCT FROM OLD.line
       OR NEW.odds IS DISTINCT FROM OLD.odds
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.game_id IS DISTINCT FROM OLD.game_id
       OR NEW.event_id IS DISTINCT FROM OLD.event_id
       OR NEW.result IS DISTINCT FROM OLD.result
       OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
       OR NEW.units IS DISTINCT FROM OLD.units
       OR NEW.voided IS DISTINCT FROM OLD.voided THEN
      RAISE EXCEPTION 'PICK_IMMUTABLE';
    END IF;
  END IF;
  -- game_id/event_id/user_id/result are never client-editable, even pre-lock
  -- (enforced by column grants); the trigger is defense in depth for any path.
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS picks_block_graded_edits ON picks;
CREATE TRIGGER picks_block_graded_edits
BEFORE UPDATE ON picks
FOR EACH ROW EXECUTE FUNCTION block_graded_pick_edits();

-- ============================================================
-- GAME SYNC (service role, called by the odds-api edge function)
-- ============================================================

CREATE OR REPLACE FUNCTION sync_games_from_api(p_games jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_game jsonb;
  v_count int := 0;
  v_event_id text;
BEGIN
  FOR v_game IN SELECT * FROM jsonb_array_elements(p_games)
  LOOP
    v_event_id := v_game->>'event_id';
    IF v_event_id IS NULL THEN
      CONTINUE;
    END IF;

    INSERT INTO games (
      event_id, sport_key, sport_name, away_team, home_team,
      game_date, game_time, commence_time, status,
      spread_away, spread_home, moneyline_away, moneyline_home,
      total_over, total_under, season, week
    ) VALUES (
      v_event_id,
      v_game->>'sport_key',
      COALESCE(v_game->>'sport_name', v_game->>'sport_key'),
      v_game->>'away_team',
      v_game->>'home_team',
      (v_game->>'game_date')::date,
      COALESCE(v_game->>'game_time', ''),
      (v_game->>'commence_time')::timestamptz,
      CASE WHEN (v_game->>'commence_time')::timestamptz > now() THEN 'upcoming' ELSE 'live' END,
      COALESCE(v_game->'spread_away', '{}'::jsonb),
      COALESCE(v_game->'spread_home', '{}'::jsonb),
      COALESCE(v_game->'moneyline_away', '{}'::jsonb),
      COALESCE(v_game->'moneyline_home', '{}'::jsonb),
      COALESCE(v_game->'total_over', '{}'::jsonb),
      COALESCE(v_game->'total_under', '{}'::jsonb),
      COALESCE((v_game->>'season')::int, EXTRACT(year FROM (v_game->>'commence_time')::timestamptz)::int),
      COALESCE((v_game->>'week')::int, 0)
    )
    ON CONFLICT (event_id) DO UPDATE SET
      sport_name = EXCLUDED.sport_name,
      game_date = EXCLUDED.game_date,
      game_time = EXCLUDED.game_time,
      -- Never move a game's start time once it has begun (prevents "reopening")
      commence_time = CASE
        WHEN games.commence_time > now() THEN EXCLUDED.commence_time
        ELSE games.commence_time
      END,
      -- Only overwrite odds when the API actually provided them
      spread_away = CASE WHEN EXCLUDED.spread_away <> '{}'::jsonb THEN EXCLUDED.spread_away ELSE games.spread_away END,
      spread_home = CASE WHEN EXCLUDED.spread_home <> '{}'::jsonb THEN EXCLUDED.spread_home ELSE games.spread_home END,
      moneyline_away = CASE WHEN EXCLUDED.moneyline_away <> '{}'::jsonb THEN EXCLUDED.moneyline_away ELSE games.moneyline_away END,
      moneyline_home = CASE WHEN EXCLUDED.moneyline_home <> '{}'::jsonb THEN EXCLUDED.moneyline_home ELSE games.moneyline_home END,
      total_over = CASE WHEN EXCLUDED.total_over <> '{}'::jsonb THEN EXCLUDED.total_over ELSE games.total_over END,
      total_under = CASE WHEN EXCLUDED.total_under <> '{}'::jsonb THEN EXCLUDED.total_under ELSE games.total_under END,
      -- Never downgrade a completed game back to upcoming/live
      status = CASE
        WHEN games.status = 'completed' THEN 'completed'
        WHEN games.status IN ('postponed', 'canceled') THEN games.status
        ELSE EXCLUDED.status
      END;

    v_count := v_count + 1;

    -- Rescheduled BEFORE start: refresh the snapshot on unlocked picks so the
    -- lock moves with the new official start time.
    UPDATE picks
    SET game_commence_time = games.commence_time
    FROM games
    WHERE games.event_id = v_event_id
      AND picks.game_id = games.id
      AND picks.locked = false
      AND games.commence_time > now()
      AND picks.game_commence_time IS DISTINCT FROM games.commence_time;
  END LOOP;

  -- Lock every pick whose game has started (server clock)
  UPDATE picks SET locked = true
  WHERE locked = false
    AND game_commence_time IS NOT NULL
    AND game_commence_time <= now();

  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION sync_games_from_api(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sync_games_from_api(jsonb) TO service_role;

-- ============================================================
-- ADMIN GRADING / CORRECTIONS
-- ============================================================

CREATE OR REPLACE FUNCTION admin_is_caller()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin);
$$;

REVOKE EXECUTE ON FUNCTION admin_is_caller() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_is_caller() TO authenticated;

CREATE OR REPLACE FUNCTION admin_set_game_status(
  p_game_id uuid,
  p_status text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_old text;
  v_pick record;
BEGIN
  IF NOT admin_is_caller() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_status NOT IN ('upcoming', 'live', 'completed', 'postponed', 'canceled') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  SELECT status INTO v_old FROM games WHERE id = p_game_id;
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'GAME_NOT_FOUND';
  END IF;

  UPDATE games SET status = p_status WHERE id = p_game_id;

  INSERT INTO admin_game_actions (game_id, admin_id, action, previous_status, new_status, reason)
  VALUES (p_game_id, auth.uid(), 'set_status', v_old, p_status, p_reason);

  -- Canceled games: void pending picks (never grade them win/loss)
  IF p_status = 'canceled' THEN
    FOR v_pick IN
      SELECT id, result FROM picks
      WHERE game_id = p_game_id AND result = 'pending' AND NOT voided
    LOOP
      UPDATE picks SET result = 'VOID', voided = true, graded_at = now(), grading_source = 'admin'
      WHERE id = v_pick.id;
      INSERT INTO pick_grading_history (pick_id, old_result, new_result, source, graded_by, reason)
      VALUES (v_pick.id, v_pick.result, 'VOID', 'admin', auth.uid(), 'game canceled: ' || p_reason);
    END LOOP;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION admin_correct_pick_result(
  p_pick_id uuid,
  p_new_result text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_old text;
BEGIN
  IF NOT admin_is_caller() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_new_result NOT IN ('WIN', 'LOSS', 'PUSH', 'VOID') THEN
    RAISE EXCEPTION 'INVALID_RESULT';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT result INTO v_old FROM picks WHERE id = p_pick_id;
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'PICK_NOT_FOUND';
  END IF;

  UPDATE picks
  SET result = p_new_result,
      voided = (p_new_result = 'VOID'),
      graded_at = now(),
      grading_source = 'admin_correction'
  WHERE id = p_pick_id;

  INSERT INTO pick_grading_history (pick_id, old_result, new_result, source, graded_by, reason)
  VALUES (p_pick_id, v_old, p_new_result, 'admin_correction', auth.uid(), p_reason);
END;
$$;

CREATE OR REPLACE FUNCTION get_grading_history(p_pick_id uuid)
RETURNS TABLE (
  old_result text,
  new_result text,
  source text,
  reason text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  SELECT h.old_result, h.new_result, h.source, h.reason, h.created_at
  FROM pick_grading_history h
  WHERE h.pick_id = p_pick_id
    AND admin_is_caller()
  ORDER BY h.created_at DESC;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_game_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_game_status(uuid, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION admin_correct_pick_result(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_correct_pick_result(uuid, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION get_grading_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_grading_history(uuid) TO authenticated;

-- ============================================================
-- TABLE LOCKDOWNS
-- ============================================================

-- games: previously ANY signed-in user could insert/update games (times, scores).
REVOKE INSERT, UPDATE, DELETE ON games FROM authenticated;
DROP POLICY IF EXISTS "games_admin_write" ON games;
DROP POLICY IF EXISTS "games_admin_update" ON games;

-- picks: clients may edit only the pick content, only while unlocked and pre-start.
REVOKE UPDATE ON picks FROM authenticated;
GRANT UPDATE (market, selection, line, odds, units) ON picks TO authenticated;

DROP POLICY IF EXISTS "picks_update_own" ON picks;
CREATE POLICY "picks_update_own_unlocked" ON picks FOR UPDATE
TO authenticated
USING (
  auth.uid() = user_id
  AND locked = false
  AND result = 'pending'
  AND NOT voided
  AND (game_commence_time IS NULL OR game_commence_time > now())
)
WITH CHECK (
  auth.uid() = user_id
  AND locked = false
  AND result = 'pending'
  AND NOT voided
  AND (game_commence_time IS NULL OR game_commence_time > now())
);

-- parlay legs: only the grading job (service role) may update results
REVOKE UPDATE ON parlay_legs FROM authenticated;
