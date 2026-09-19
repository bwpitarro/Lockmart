/*
# Add pending plan change column to user_memberships

## Purpose
When a user changes their membership plan mid-week, the new plan's picks_per_week
should take effect on the next Wednesday 5 AM CST refresh — not immediately.
This migration adds a `pending_plan_change` jsonb column to store the deferred
plan details until the weekly refresh applies them.

## Changes
1. Adds `pending_plan_change` jsonb column to `user_memberships` (nullable).
   When non-null, it contains: { plan_tier, billing_type, price, picks_per_week }
   for the plan the user switched to. On the next weekly refresh, these values
   are promoted to the main columns and picks_remaining is set to the new
   picks_per_week.

## Security
- No RLS changes. The column is readable/writable via existing membership policies.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'user_memberships' AND column_name = 'pending_plan_change'
  ) THEN
    ALTER TABLE user_memberships ADD COLUMN pending_plan_change jsonb;
  END IF;
END $$;
