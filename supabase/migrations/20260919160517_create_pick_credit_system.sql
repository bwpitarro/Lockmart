/*
# Pick Credit System — Replace Monthly Membership with Pay-Per-Pick Bundles

## Overview
Replaces the monthly membership model (weekly pick allowances with Wednesday refreshes)
with a credit-based system where users buy pick bundles that don't expire.

## New Tables
- `pick_credit_accounts` — One row per user tracking their credit balance and auto-recharge settings
  - `user_id` (uuid, PK+FK to auth.users) — the account owner
  - `credits_remaining` (int, default 0) — how many unlocks the user has left
  - `auto_recharge_enabled` (bool, default false) — whether to auto-charge when credits hit 0
  - `auto_recharge_bundle` (text, nullable) — which bundle to auto-buy ('10' or '25')
  - `stripe_customer_id` (text, nullable) — Stripe customer ID for when Stripe is connected
  - `created_at`, `updated_at` (timestamptz)

- `pick_credit_purchases` — Transaction log of all credit bundle purchases
  - `id` (uuid, PK)
  - `user_id` (uuid, FK to auth.users)
  - `bundle_size` (int) — 10 or 25
  - `amount_paid` (numeric) — $10.00 or $25.00
  - `creator_fund_amount` (numeric) — 50% of amount_paid
  - `stripe_payment_intent_id` (text, nullable) — filled when Stripe is connected
  - `status` (text, default 'completed') — 'completed', 'pending', 'failed'
  - `created_at` (timestamptz)

## Modified Tables
- `unlocked_picks` — Added `credits_used` (int, default 1) and `creator_payout` (numeric, default 0.50)
  to track the credit cost and creator earnings per unlock.

## Security
- RLS enabled on both new tables.
- Owner-scoped CRUD: users can only read/write their own credit account and purchases.
- The `pick_credit_accounts` table has a special INSERT policy allowing users to create
  their own account row (upsert pattern) since every user needs one.
*/

-- Create pick_credit_accounts table
CREATE TABLE IF NOT EXISTS pick_credit_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  credits_remaining int NOT NULL DEFAULT 0,
  auto_recharge_enabled boolean NOT NULL DEFAULT false,
  auto_recharge_bundle text DEFAULT '10',
  stripe_customer_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE pick_credit_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_credits" ON pick_credit_accounts;
CREATE POLICY "select_own_credits"
ON pick_credit_accounts FOR SELECT
TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_credits" ON pick_credit_accounts;
CREATE POLICY "insert_own_credits"
ON pick_credit_accounts FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_credits" ON pick_credit_accounts;
CREATE POLICY "update_own_credits"
ON pick_credit_accounts FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_credits" ON pick_credit_accounts;
CREATE POLICY "delete_own_credits"
ON pick_credit_accounts FOR DELETE
TO authenticated USING (auth.uid() = user_id);

-- Create pick_credit_purchases table
CREATE TABLE IF NOT EXISTS pick_credit_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  bundle_size int NOT NULL,
  amount_paid numeric(10,2) NOT NULL,
  creator_fund_amount numeric(10,2) NOT NULL,
  stripe_payment_intent_id text,
  status text NOT NULL DEFAULT 'completed',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE pick_credit_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_purchases" ON pick_credit_purchases;
CREATE POLICY "select_own_purchases"
ON pick_credit_purchases FOR SELECT
TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_purchases" ON pick_credit_purchases;
CREATE POLICY "insert_own_purchases"
ON pick_credit_purchases FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_purchases" ON pick_credit_purchases;
CREATE POLICY "update_own_purchases"
ON pick_credit_purchases FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_purchases" ON pick_credit_purchases;
CREATE POLICY "delete_own_purchases"
ON pick_credit_purchases FOR DELETE
TO authenticated USING (auth.uid() = user_id);

-- Add credits_used and creator_payout to unlocked_picks
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'unlocked_picks' AND column_name = 'credits_used') THEN
    ALTER TABLE unlocked_picks ADD COLUMN credits_used int NOT NULL DEFAULT 1;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'unlocked_picks' AND column_name = 'creator_payout') THEN
    ALTER TABLE unlocked_picks ADD COLUMN creator_payout numeric(10,2) NOT NULL DEFAULT 0.50;
  END IF;
END $$;

-- Migrate existing users: give them a credit account with their remaining picks
INSERT INTO pick_credit_accounts (user_id, credits_remaining)
SELECT um.user_id, GREATEST(um.picks_remaining, 0)
FROM user_memberships um
ON CONFLICT (user_id) DO NOTHING;

-- Give every user who doesn't have a membership a starting account with 0 credits
INSERT INTO pick_credit_accounts (user_id, credits_remaining)
SELECT p.user_id, 0
FROM profiles p
WHERE NOT EXISTS (SELECT 1 FROM pick_credit_accounts pca WHERE pca.user_id = p.user_id)
ON CONFLICT (user_id) DO NOTHING;

-- Create index for lookups
CREATE INDEX IF NOT EXISTS idx_pick_credit_purchases_user_id ON pick_credit_purchases(user_id);
