/*
# Phase 3 fix — trigger must not block privileged grading

## Problem
`picks_block_graded_edits` treated any update to a locked pick as a tampering attempt,
which would also block the legitimate grading path (service role webhook updates results
of picks whose games are locked) and admin corrections.

## Fix
The immutability checks now apply only to ordinary authenticated callers. The service
role (grading job) and verified admins (admin_correct_pick_result, which has its own
audit trail) bypass the trigger. Column-level grants still prevent clients from writing
`result`, `graded_at`, etc. directly.
*/

CREATE OR REPLACE FUNCTION block_graded_pick_edits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  -- Service role (grading job) and verified admins (audited correction functions)
  -- are exempt; ordinary users can never alter locked or graded picks.
  IF auth.uid() IS NULL OR admin_is_caller() THEN
    RETURN NEW;
  END IF;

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

  RETURN NEW;
END;
$$;
