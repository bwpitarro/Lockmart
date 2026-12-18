/*
# Restore the strict pick-update guard on the AI metadata columns

1. Purpose
   The Phase 13 AI metadata migration added a `Creators manage own picks` UPDATE
   policy that matched on ownership only. The pre-existing policy
   (`picks_update_own_unlocked`) is stricter: it also requires the pick to be
   unlocked, still pending, not voided, and not yet started. That stricter rule
   is restored here and the new AI metadata columns are granted under the same
   restriction — a locked or graded pick can never be modified through the
   client, including its AI-assisted label.

2. Security changes
   - Drops the ownership-only UPDATE policy on picks.
   - `picks_update_own_unlocked` remains the sole UPDATE policy.
   - Column grants stay unchanged: (market, selection, line, odds, units,
     ai_assisted, ai_tools_used) for the row owner, subject to the strict policy.

3. Important notes
   - Marks of an already-locked pick's write-up can still be handled by admins
     through privileged paths if ever needed; the client can never do it.
*/
DROP POLICY IF EXISTS "Creators manage own picks" ON public.picks;
