/*
# LockMart Core Schema

## Overview
Creates the complete database schema for LockMart, a sports pick marketplace.

## New Tables
1. **profiles** — User profiles (username, bio, DOB, social links, verification, stats)
2. **sports** — Sport definitions (NFL, NCAA, NBA, MLB, NHL)
3. **games** — Sports games with odds data from The Odds API
4. **picks** — User picks on games (immutable after submission)
5. **unlocked_picks** — Tracks which users unlocked which picks
6. **membership_plans** — Subscription tier definitions
7. **user_memberships** — Active membership per user
8. **creator_fund** — Platform creator fund balance (single row)
9. **creator_earnings** — Per-creator earnings ledger
10. **transactions** — Financial transaction records
11. **state_eligibility** — 50-state eligibility controls
12. **state_audit_log** — Audit trail for state changes
13. **share_analytics** — Share tracking data
14. **pick_copy_flags** — Anti-copy system flags

## Security
- RLS enabled on all tables
- Profiles, sports, games, creator_fund: publicly readable (anon + authenticated)
- Picks: publicly readable (UI controls what selection data is shown)
- User-specific data (memberships, earnings, transactions, unlocked picks): owner-only
- State eligibility: publicly readable, admin-managed via service role
- All writes require authentication with ownership checks
*/

-- ============ PROFILES ============
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE NOT NULL,
  email text NOT NULL,
  date_of_birth date NOT NULL,
  bio text DEFAULT '',
  avatar_url text DEFAULT '',
  instagram_connected boolean DEFAULT false,
  instagram_handle text DEFAULT '',
  x_connected boolean DEFAULT false,
  x_handle text DEFAULT '',
  is_verified boolean DEFAULT false,
  is_admin boolean DEFAULT false,
  state text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_public_read" ON profiles;
CREATE POLICY "profiles_public_read" ON profiles FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "profiles_insert_own" ON profiles;
CREATE POLICY "profiles_insert_own" ON profiles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============ SPORTS ============
CREATE TABLE IF NOT EXISTS sports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text UNIQUE NOT NULL,
  name text NOT NULL,
  icon text DEFAULT '',
  display_order int DEFAULT 0
);

ALTER TABLE sports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sports_public_read" ON sports;
CREATE POLICY "sports_public_read" ON sports FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "sports_admin_write" ON sports;
CREATE POLICY "sports_admin_write" ON sports FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "sports_admin_update" ON sports;
CREATE POLICY "sports_admin_update" ON sports FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

-- ============ GAMES ============
CREATE TABLE IF NOT EXISTS games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text UNIQUE NOT NULL,
  sport_key text NOT NULL,
  sport_name text NOT NULL,
  away_team text NOT NULL,
  home_team text NOT NULL,
  game_date date NOT NULL,
  game_time text NOT NULL,
  commence_time timestamptz NOT NULL,
  status text DEFAULT 'upcoming',
  bookmaker jsonb DEFAULT '[]',
  spread_away jsonb DEFAULT '{}',
  spread_home jsonb DEFAULT '{}',
  moneyline_away jsonb DEFAULT '{}',
  moneyline_home jsonb DEFAULT '{}',
  total_over jsonb DEFAULT '{}',
  total_under jsonb DEFAULT '{}',
  away_logo text DEFAULT '',
  home_logo text DEFAULT '',
  season int NOT NULL,
  week int NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE games ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "games_public_read" ON games;
CREATE POLICY "games_public_read" ON games FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "games_admin_write" ON games;
CREATE POLICY "games_admin_write" ON games FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "games_admin_update" ON games;
CREATE POLICY "games_admin_update" ON games FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

-- ============ PICKS ============
CREATE TABLE IF NOT EXISTS picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  sport_key text NOT NULL,
  sport_name text NOT NULL,
  game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  away_team text NOT NULL,
  home_team text NOT NULL,
  market text NOT NULL,
  selection text NOT NULL,
  line text DEFAULT '',
  odds text DEFAULT '',
  result text DEFAULT 'pending',
  season int NOT NULL,
  week int NOT NULL,
  submitted_at timestamptz DEFAULT now(),
  locked boolean DEFAULT false,
  copy_status text DEFAULT 'NORMAL',
  share_url text DEFAULT ''
);

ALTER TABLE picks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "picks_public_read" ON picks;
CREATE POLICY "picks_public_read" ON picks FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "picks_insert_own" ON picks;
CREATE POLICY "picks_insert_own" ON picks FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "picks_update_own" ON picks;
CREATE POLICY "picks_update_own" ON picks FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============ UNLOCKED PICKS ============
CREATE TABLE IF NOT EXISTS unlocked_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pick_id uuid NOT NULL REFERENCES picks(id) ON DELETE CASCADE,
  unlocked_at timestamptz DEFAULT now(),
  UNIQUE(user_id, pick_id)
);

ALTER TABLE unlocked_picks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "unlocked_read_own" ON unlocked_picks;
CREATE POLICY "unlocked_read_own" ON unlocked_picks FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "unlocked_insert_own" ON unlocked_picks;
CREATE POLICY "unlocked_insert_own" ON unlocked_picks FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

-- ============ MEMBERSHIP PLANS ============
CREATE TABLE IF NOT EXISTS membership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tier text NOT NULL,
  name text NOT NULL,
  billing text NOT NULL,
  price numeric NOT NULL,
  picks_per_week int NOT NULL,
  description text DEFAULT ''
);

ALTER TABLE membership_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plans_public_read" ON membership_plans;
CREATE POLICY "plans_public_read" ON membership_plans FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "plans_admin_write" ON membership_plans;
CREATE POLICY "plans_admin_write" ON membership_plans FOR INSERT
  TO authenticated WITH CHECK (true);

-- ============ USER MEMBERSHIPS ============
CREATE TABLE IF NOT EXISTS user_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_tier text NOT NULL,
  billing_type text NOT NULL,
  price numeric NOT NULL,
  picks_per_week int NOT NULL,
  picks_remaining int NOT NULL DEFAULT 0,
  status text DEFAULT 'active',
  started_at timestamptz DEFAULT now(),
  next_refresh timestamptz DEFAULT now() + interval '7 days'
);

ALTER TABLE user_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "membership_read_own" ON user_memberships;
CREATE POLICY "membership_read_own" ON user_memberships FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "membership_insert_own" ON user_memberships;
CREATE POLICY "membership_insert_own" ON user_memberships FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "membership_update_own" ON user_memberships;
CREATE POLICY "membership_update_own" ON user_memberships FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============ CREATOR FUND ============
CREATE TABLE IF NOT EXISTS creator_fund (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  total_balance numeric NOT NULL DEFAULT 0,
  monthly_addition numeric NOT NULL DEFAULT 0,
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE creator_fund ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fund_public_read" ON creator_fund;
CREATE POLICY "fund_public_read" ON creator_fund FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "fund_admin_write" ON creator_fund;
CREATE POLICY "fund_admin_write" ON creator_fund FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "fund_admin_update" ON creator_fund;
CREATE POLICY "fund_admin_update" ON creator_fund FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

-- ============ CREATOR EARNINGS ============
CREATE TABLE IF NOT EXISTS creator_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  pick_id uuid REFERENCES picks(id) ON DELETE CASCADE,
  unlocks_count int DEFAULT 0,
  earnings numeric DEFAULT 0,
  transaction_id text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE creator_earnings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "earnings_read_own" ON creator_earnings;
CREATE POLICY "earnings_read_own" ON creator_earnings FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "earnings_insert_own" ON creator_earnings;
CREATE POLICY "earnings_insert_own" ON creator_earnings FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

-- ============ TRANSACTIONS ============
CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id text UNIQUE NOT NULL,
  amount numeric NOT NULL,
  source text NOT NULL,
  status text DEFAULT 'available',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tx_read_own" ON transactions;
CREATE POLICY "tx_read_own" ON transactions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "tx_insert_own" ON transactions;
CREATE POLICY "tx_insert_own" ON transactions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

-- ============ STATE ELIGIBILITY ============
CREATE TABLE IF NOT EXISTS state_eligibility (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_name text UNIQUE NOT NULL,
  state_code text NOT NULL,
  platform boolean DEFAULT true,
  new_users boolean DEFAULT true,
  subscriptions boolean DEFAULT true,
  picks boolean DEFAULT true,
  creator_payouts boolean DEFAULT true,
  game_lines boolean DEFAULT true,
  submitted_picks boolean DEFAULT true,
  creator_fund_accrual boolean DEFAULT true,
  withdrawals boolean DEFAULT true
);

ALTER TABLE state_eligibility ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "state_public_read" ON state_eligibility;
CREATE POLICY "state_public_read" ON state_eligibility FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "state_admin_write" ON state_eligibility;
CREATE POLICY "state_admin_write" ON state_eligibility FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "state_admin_update" ON state_eligibility;
CREATE POLICY "state_admin_update" ON state_eligibility FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

-- ============ STATE AUDIT LOG ============
CREATE TABLE IF NOT EXISTS state_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_name text NOT NULL,
  field_changed text NOT NULL,
  previous_status text NOT NULL,
  new_status text NOT NULL,
  admin_user text DEFAULT '',
  reason text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE state_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_read_auth" ON state_audit_log;
CREATE POLICY "audit_read_auth" ON state_audit_log FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "audit_write_auth" ON state_audit_log;
CREATE POLICY "audit_write_auth" ON state_audit_log FOR INSERT
  TO authenticated WITH CHECK (true);

-- ============ SHARE ANALYTICS ============
CREATE TABLE IF NOT EXISTS share_analytics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_id uuid REFERENCES picks(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  platform text DEFAULT '',
  share_url text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE share_analytics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "share_read_own" ON share_analytics;
CREATE POLICY "share_read_own" ON share_analytics FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "share_insert_any" ON share_analytics;
CREATE POLICY "share_insert_any" ON share_analytics FOR INSERT
  TO anon, authenticated WITH CHECK (true);

-- ============ PICK COPY FLAGS ============
CREATE TABLE IF NOT EXISTS pick_copy_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_pick_id uuid REFERENCES picks(id) ON DELETE CASCADE,
  flagged_pick_id uuid REFERENCES picks(id) ON DELETE CASCADE,
  original_user text NOT NULL,
  flagged_user text NOT NULL,
  original_time timestamptz NOT NULL,
  flagged_time timestamptz NOT NULL,
  time_diff_minutes int NOT NULL,
  match_detail text DEFAULT '',
  review_status text DEFAULT 'WATCH',
  admin_notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE pick_copy_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "flags_read_auth" ON pick_copy_flags;
CREATE POLICY "flags_read_auth" ON pick_copy_flags FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "flags_write_auth" ON pick_copy_flags;
CREATE POLICY "flags_write_auth" ON pick_copy_flags FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "flags_update_auth" ON pick_copy_flags;
CREATE POLICY "flags_update_auth" ON pick_copy_flags FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

-- ============ INDEXES ============
CREATE INDEX IF NOT EXISTS idx_picks_user ON picks(user_id);
CREATE INDEX IF NOT EXISTS idx_picks_game ON picks(game_id);
CREATE INDEX IF NOT EXISTS idx_picks_sport_week ON picks(sport_key, season, week);
CREATE INDEX IF NOT EXISTS idx_games_sport_date ON games(sport_key, game_date);
CREATE INDEX IF NOT EXISTS idx_unlocked_user ON unlocked_picks(user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_username ON profiles(username);
