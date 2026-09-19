/*
# Create odds cache table

## Purpose
Stores cached odds data fetched from The Odds API so that multiple site visitors
share a single API call instead of each visitor triggering a fresh request.
The edge function checks this table first and only calls The Odds API when the
cache is older than 5 minutes.

## New Tables
- `odds_cache`
  - `id` (serial, primary key) — surrogate key
  - `cache_key` (text, unique) — identifies what was cached (e.g. "games:all", "games:nfl", "props:<sport>:<eventId>")
  - `payload` (jsonb) — the full API response stored as JSON
  - `fetched_at` (timestamptz) — when the data was last pulled from The Odds API

## Security
- RLS enabled on `odds_cache`.
- The table is written only by the edge function (service role, bypasses RLS).
- All authenticated users can read cached odds (SELECT only).
- No INSERT/UPDATE/DELETE policies for authenticated or anon users — only the
  service role (used by the edge function) can write, and it bypasses RLS.
*/

CREATE TABLE IF NOT EXISTS odds_cache (
  id serial PRIMARY KEY,
  cache_key text UNIQUE NOT NULL,
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE odds_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read_odds_cache" ON odds_cache;
CREATE POLICY "read_odds_cache"
  ON odds_cache FOR SELECT
  TO anon, authenticated
  USING (true);
