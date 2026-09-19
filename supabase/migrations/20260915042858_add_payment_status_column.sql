/*
# Add payment_status column to user_memberships

## Purpose
Track whether a user's card-on-file payment succeeded or was declined.
When declined, the user gets no picks until they update their card info.

## Changes
1. Adds `payment_status` text column to `user_memberships` (defaults 'current').
   Values: 'current' (payment ok), 'declined' (card declined), 'retrying' (retry scheduled).

## Security
- No RLS changes. Readable/writable via existing membership policies.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'user_memberships' AND column_name = 'payment_status'
  ) THEN
    ALTER TABLE user_memberships ADD COLUMN payment_status text DEFAULT 'current';
  END IF;
END $$;
