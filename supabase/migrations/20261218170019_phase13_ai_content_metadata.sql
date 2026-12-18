/*
# Phase 13 — AI-assisted content tool metadata (design-only, OFF by default)

1. Purpose
   Phase 13 §6 evaluates AI-assisted content tools. NO external AI provider is
   connected — no keys, no paid integration, no data leaves the platform. This
   migration only adds two nullable, creator-owned metadata columns so the
   disclosure and approval workflow can exist once (and if) the owner approves
   an actual AI integration in a future phase:
   - picks.ai_assisted (boolean, default false): the creator marks a pick's
     accompanying write-up as AI-draft-assisted. The pick itself, its market,
     line, odds, and lock state are NEVER touched by any AI workflow.
   - picks.ai_tools_used (text): free-text label of the tool used, for display.

2. Modified tables
   - picks: adds ai_assisted (boolean NOT NULL DEFAULT false),
     ai_tools_used (text NULL). Additive only; no existing column changes.

3. Security changes
   - authenticated keeps its existing column-scoped UPDATE grants
     (market, selection, line, odds, units) and gains UPDATE on the two new
     columns only. No other pick column becomes writable.
   - AI cannot write to this table: there is no AI integration at all. Only the
     authenticated pick owner can flag their own rows (UPDATE policy below
     matches the pre-existing per-column owner pattern).

4. Important notes
   - Defaults are OFF; nothing displays differently until a creator opts in.
   - Guardrails enforced by design: AI never selects/changes picks, changes
     odds/lines, publishes, modifies locked picks, fabricates stats, or claims
     guaranteed wins. Any future AI-drafted text requires explicit creator
     approval before it is saved or shown — nothing here wires that up.
*/
ALTER TABLE public.picks
  ADD COLUMN IF NOT EXISTS ai_assisted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_tools_used text;

GRANT UPDATE (ai_assisted, ai_tools_used) ON public.picks TO authenticated;

DROP POLICY IF EXISTS "Creators manage own picks" ON public.picks;
CREATE POLICY "Creators manage own picks"
ON public.picks FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);
