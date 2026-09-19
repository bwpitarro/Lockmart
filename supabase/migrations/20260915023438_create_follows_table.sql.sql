/*
# Create follows table for user follow system

1. New Tables
- `follows`
  - `id` (uuid, primary key)
  - `follower_id` (uuid, not null — the user who is following)
  - `followee_id` (uuid, not null — the user being followed)
  - `created_at` (timestamptz, defaults to now())
  - Unique constraint on (follower_id, followee_id) to prevent duplicate follows
  - Check constraint preventing self-follows

2. Security
- Enable RLS on `follows`.
- SELECT: authenticated users can see all follows (follow relationships are public so people can see who follows whom).
- INSERT: authenticated users can only insert a row where they are the follower.
- DELETE: authenticated users can only delete a row where they are the follower (unfollow).
- UPDATE: not needed — a follow relationship is created or deleted, never modified.

3. Indexes
- Index on `follower_id` for querying who a user is following.
- Index on `followee_id` for querying a user's followers.
*/

CREATE TABLE IF NOT EXISTS follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  followee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  UNIQUE(follower_id, followee_id),
  CHECK (follower_id != followee_id)
);

CREATE INDEX IF NOT EXISTS idx_follows_follower_id ON follows(follower_id);
CREATE INDEX IF NOT EXISTS idx_follows_followee_id ON follows(followee_id);

ALTER TABLE follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_follows" ON follows;
CREATE POLICY "select_follows" ON follows FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_own_follow" ON follows;
CREATE POLICY "insert_own_follow" ON follows FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = follower_id);

DROP POLICY IF EXISTS "delete_own_follow" ON follows;
CREATE POLICY "delete_own_follow" ON follows FOR DELETE
  TO authenticated USING (auth.uid() = follower_id);
