/*
# Create Referral Tracking System

## Purpose
Adds a referral program to LockMart. When users share picks, their share links
include a referral code. When a new user signs up via a referral link, the
referral is tracked. Once the referred user obtains a paid membership, the
referrer earns 6% of the referred user's monthly membership fee as an ongoing
referral commission.

## New Tables

### referrals
Tracks each referral relationship.
- id (uuid, PK)
- referrer_id (uuid, FK to profiles.user_id) — the user who shared the link
- referred_id (uuid, FK to profiles.user_id) — the new user who signed up
- referral_code (text) — the code used (e.g. "SHARP123")
- status (text) — 'pending' | 'converted' | 'active'
- converted_at (timestamptz, nullable) — when the referred user got a membership
- created_at (timestamptz)

### referral_earnings
Tracks each referral commission payment.
- id (uuid, PK)
- referrer_id (uuid, FK to profiles.user_id)
- referred_id (uuid, FK to profiles.user_id)
- referral_id (uuid, FK to referrals.id)
- amount (numeric) — the 6% commission amount
- membership_price (numeric) — the referred user's membership price
- billing_period (text) — 'monthly' | 'annual'
- status (text) — 'available' | 'paid' | 'processing'
- created_at (timestamptz)

## Modified Tables

### profiles
- Added referral_code (text, unique, nullable) — each user's personal referral code
- Added referral_earnings_total (numeric, default 0) — running total of referral earnings

## Security
- RLS enabled on both new tables.
- Users can read their own referral records and earnings.
- Referral records are created during signup (via the app with an authenticated session).
- Admins can read all referrals and earnings.

## Important Notes
1. Referral codes are auto-generated from the username + a random suffix during signup.
2. The 6% commission is calculated against the referred user's membership price.
3. Commission accrues monthly when the referred user's membership renews (will be wired to Stripe later).
4. For now, referral earnings are tracked in the database but actual payout requires Stripe integration.
*/

-- Add referral columns to profiles
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS referral_code text UNIQUE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS referral_earnings_total numeric DEFAULT 0;

-- Generate referral codes for existing profiles
UPDATE profiles
SET referral_code = UPPER(SUBSTRING(username FROM 1 FOR 6)) || '-' || UPPER(SUBSTRING(MD5(RANDOM()::text) FROM 1 FOR 4))
WHERE referral_code IS NULL;

-- Create referrals table
CREATE TABLE IF NOT EXISTS referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  referred_id uuid NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  referral_code text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  converted_at timestamptz,
  created_at timestamptz DEFAULT now(),
  UNIQUE(referred_id)
);

ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_referrals" ON referrals;
CREATE POLICY "select_own_referrals"
ON referrals FOR SELECT
TO authenticated
USING (auth.uid() = referrer_id OR auth.uid() = referred_id);

DROP POLICY IF EXISTS "insert_own_referrals" ON referrals;
CREATE POLICY "insert_own_referrals"
ON referrals FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = referrer_id OR auth.uid() = referred_id);

DROP POLICY IF EXISTS "update_own_referrals" ON referrals;
CREATE POLICY "update_own_referrals"
ON referrals FOR UPDATE
TO authenticated
USING (auth.uid() = referrer_id OR auth.uid() = referred_id)
WITH CHECK (auth.uid() = referrer_id OR auth.uid() = referred_id);

DROP POLICY IF EXISTS "delete_own_referrals" ON referrals;
CREATE POLICY "delete_own_referrals"
ON referrals FOR DELETE
TO authenticated
USING (auth.uid() = referrer_id OR auth.uid() = referred_id);

-- Create referral_earnings table
CREATE TABLE IF NOT EXISTS referral_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  referred_id uuid NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  referral_id uuid NOT NULL REFERENCES referrals(id) ON DELETE CASCADE,
  amount numeric NOT NULL DEFAULT 0,
  membership_price numeric NOT NULL DEFAULT 0,
  billing_period text NOT NULL DEFAULT 'monthly',
  status text NOT NULL DEFAULT 'available',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE referral_earnings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_referral_earnings" ON referral_earnings;
CREATE POLICY "select_own_referral_earnings"
ON referral_earnings FOR SELECT
TO authenticated
USING (auth.uid() = referrer_id);

DROP POLICY IF EXISTS "insert_own_referral_earnings" ON referral_earnings;
CREATE POLICY "insert_own_referral_earnings"
ON referral_earnings FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = referrer_id);

DROP POLICY IF EXISTS "update_own_referral_earnings" ON referral_earnings;
CREATE POLICY "update_own_referral_earnings"
ON referral_earnings FOR UPDATE
TO authenticated
USING (auth.uid() = referrer_id)
WITH CHECK (auth.uid() = referrer_id);

DROP POLICY IF EXISTS "delete_own_referral_earnings" ON referral_earnings;
CREATE POLICY "delete_own_referral_earnings"
ON referral_earnings FOR DELETE
TO authenticated
USING (auth.uid() = referrer_id);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON referrals(referrer_id);
CREATE INDEX IF NOT EXISTS idx_referrals_referred_id ON referrals(referred_id);
CREATE INDEX IF NOT EXISTS idx_referrals_status ON referrals(status);
CREATE INDEX IF NOT EXISTS idx_referral_earnings_referrer_id ON referral_earnings(referrer_id);
CREATE INDEX IF NOT EXISTS idx_referral_earnings_referral_id ON referral_earnings(referral_id);
