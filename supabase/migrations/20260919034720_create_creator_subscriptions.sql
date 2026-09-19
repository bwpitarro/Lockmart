/*
# Creator Subscription System (OnlyFans-style)

## Overview
Replaces the old flat membership model with a per-creator subscription system.
Each handicapper (creator) sets their own monthly subscription price. Fans subscribe
to individual creators to unlock ALL of that creator's picks. Creators earn 80% of
their subscription revenue, with 20% platform fee. No Stripe yet — subscriptions
activate instantly for testing. A `stripe_subscription_id` column is included so
Stripe can be plugged in later without schema changes.

## New Tables

### creator_subscriptions
Tracks a fan's subscription to a specific creator.
- subscriber_id (uuid): the fan who pays
- creator_id (uuid): the handicapper who earns
- monthly_price (numeric): price at time of subscription
- creator_payout (numeric): 80% of monthly_price, accrued to creator
- platform_fee (numeric): 20% of monthly_price
- status (text): 'active', 'canceled', 'expired'
- billing_cycle (text): 'monthly' (ready for 'annual' later)
- current_period_start / current_period_end (timestamptz): subscription period
- canceled_at (timestamptz): when the fan canceled (access continues until period end)
- stripe_subscription_id (text): null for now, populated when Stripe is added
- payment_status (text): 'current' (ready for 'declined' etc. later)

### creator_payouts
Tracks earnings accrued to each creator from their subscriptions.
- creator_id (uuid): the earning creator
- subscription_id (uuid): which subscription generated this payout
- subscriber_id (uuid): who paid
- amount (numeric): creator's share for this period
- status (text): 'available', 'withdrawn'
- period_start / period_end (timestamptz): which billing period this covers
- stripe_subscription_id (text): for reconciliation when Stripe is added

## Modified Tables

### profiles
- subscription_price (numeric, default 9.99): monthly price the creator charges
- is_creator_enabled (boolean, default false): whether the creator has turned on subscriptions
- subscription_bio (text, default ''): promotional text shown on the subscribe card

## Security
- RLS enabled on both new tables.
- creator_subscriptions: subscribers can read/insert their own; creators can read
  their own subscribers. Only the subscriber can cancel (update) their own subscription.
- creator_payouts: creators can read their own payouts. No direct inserts/updates
  from the client — the subscription edge function or admin manages these. A simple
  INSERT policy is included for the no-Stripe testing mode so the client can create
  payouts when subscribing.
- profiles: new columns are readable by authenticated users; only the owner can
  update their own subscription_price, is_creator_enabled, and subscription_bio.

## Important Notes
1. No Stripe integration yet. Subscriptions activate immediately on the client side.
   When Stripe is added, the flow will be: create Stripe checkout → webhook confirms
   payment → insert row with stripe_subscription_id. The schema is already ready.
2. Creator payout ratio is 80/20 (creator/platform). This is computed at subscription
   time and stored in creator_payouts so it's stable per billing period.
3. A fan subscribed to a creator can see ALL of that creator's picks (no per-pick
   unlocking needed). The old per-pick unlock system remains for non-subscribed
   creators via the existing membership picks.
*/

-- Add subscription columns to profiles
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS subscription_price numeric NOT NULL DEFAULT 9.99,
  ADD COLUMN IF NOT EXISTS is_creator_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS subscription_bio text NOT NULL DEFAULT '';

-- ============================================================
-- creator_subscriptions
-- ============================================================
CREATE TABLE IF NOT EXISTS creator_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  monthly_price numeric NOT NULL,
  creator_payout numeric NOT NULL,
  platform_fee numeric NOT NULL,
  status text NOT NULL DEFAULT 'active',
  billing_cycle text NOT NULL DEFAULT 'monthly',
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  canceled_at timestamptz,
  stripe_subscription_id text,
  payment_status text NOT NULL DEFAULT 'current',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscriber_id, creator_id)
);

CREATE INDEX IF NOT EXISTS idx_creator_subscriptions_creator
  ON creator_subscriptions (creator_id);
CREATE INDEX IF NOT EXISTS idx_creator_subscriptions_subscriber
  ON creator_subscriptions (subscriber_id);

ALTER TABLE creator_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_subscriptions_as_subscriber" ON creator_subscriptions;
CREATE POLICY "select_own_subscriptions_as_subscriber"
  ON creator_subscriptions FOR SELECT
  TO authenticated
  USING (auth.uid() = subscriber_id OR auth.uid() = creator_id);

DROP POLICY IF EXISTS "insert_own_subscription" ON creator_subscriptions;
CREATE POLICY "insert_own_subscription"
  ON creator_subscriptions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = subscriber_id);

DROP POLICY IF EXISTS "cancel_own_subscription" ON creator_subscriptions;
CREATE POLICY "cancel_own_subscription"
  ON creator_subscriptions FOR UPDATE
  TO authenticated
  USING (auth.uid() = subscriber_id)
  WITH CHECK (auth.uid() = subscriber_id);

DROP POLICY IF EXISTS "delete_own_subscription" ON creator_subscriptions;
CREATE POLICY "delete_own_subscription"
  ON creator_subscriptions FOR DELETE
  TO authenticated
  USING (auth.uid() = subscriber_id);

-- ============================================================
-- creator_payouts
-- ============================================================
CREATE TABLE IF NOT EXISTS creator_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES creator_subscriptions(id) ON DELETE CASCADE,
  subscriber_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  status text NOT NULL DEFAULT 'available',
  period_start timestamptz NOT NULL DEFAULT now(),
  period_end timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  stripe_subscription_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_creator_payouts_creator
  ON creator_payouts (creator_id);
CREATE INDEX IF NOT EXISTS idx_creator_payouts_status
  ON creator_payouts (status);

ALTER TABLE creator_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_payouts" ON creator_payouts;
CREATE POLICY "select_own_payouts"
  ON creator_payouts FOR SELECT
  TO authenticated
  USING (auth.uid() = creator_id);

DROP POLICY IF EXISTS "insert_own_payouts" ON creator_payouts;
CREATE POLICY "insert_own_payouts"
  ON creator_payouts FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = creator_id OR auth.uid() = subscriber_id);
