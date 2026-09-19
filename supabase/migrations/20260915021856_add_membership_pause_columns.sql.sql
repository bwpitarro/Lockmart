/*
# Add pause support to user memberships

1. Schema changes
- Add `paused_at` (timestamptz, nullable) — records when the user paused their membership.
- Add `resumes_at` (timestamptz, nullable) — records when the membership should automatically resume.

2. Security
- No RLS policy changes needed. The existing `membership_update_own` policy already allows
  users to update their own row, which covers setting status to 'paused' and back to 'active'.

3. Important notes
- Pausing sets `status = 'paused'` and zeroes out `picks_remaining` so the user cannot submit picks while paused.
- Resuming sets `status = 'active'` and restores `picks_remaining` to the full `picks_per_week` value.
- The `status` column already exists with a default of 'active'.
*/

ALTER TABLE user_memberships
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS resumes_at timestamptz;
