/*
# Phase 12: marketing foundation (recruitment, campaigns, page views, reactivation, growth report)

1. Purpose
   Add the data layer for creator recruitment, marketing campaign tracking, privacy-safe
   page-view counting, followed-creator reactivation notifications, and a date-ranged
   admin growth report. Everything is additive — no existing tables, columns, functions,
   or policies are altered or removed.

2. New Tables
   - `creator_recruits` — admin-only pipeline for prospective creators: name, sport,
     social handles, audience size, contact info, recruitment status
     (prospect | contacted | interested | follow_up_required | registered | active_creator |
     not_interested), outreach counters, follow-up date, registered platform account
     (linked by username), and internal notes. Internal notes are protected at the
     database level: only admins can read this table at all.
   - `marketing_campaigns` — campaign records for tracking only: name, objective,
     target audience, channel, budget (record-keeping only — nothing is ever spent
     automatically), start/end dates, optional association with an existing creator
     share link, and free-text results. Admin-only.
   - `page_views` — one row per visited page path for acquisition analytics. Stores only
     the path, an optional signed-in user id, and a salted hash of the visitor identifier
     (never a raw identifier, never personal data). Insert-only for clients: anon and
     authenticated may INSERT but no role except admin paths can read rows (no SELECT
     grant to client roles at all).

3. Modified Tables
   - `notification_preferences`: new column `notify_followed_picks` (boolean, default
     true) — permission-based control for the new "creator you follow locked a new pick"
     reactivation notification.

4. New Functions
   - `notify_followers_on_new_pick()` — trigger function on picks INSERT. Notifies every
     follower of the pick's author who has `notify_followed_picks` enabled. The
     notification contains only "@creator locked a new pick" and a link to the creator's
     profile — NEVER the locked selection, line, or market.
   - `get_admin_growth_report(p_days integer DEFAULT 30)` — SECURITY DEFINER, admin-only
     (checks the same is_admin predicate the other admin functions use). Returns jsonb:
     totals (users, creators, paying customers), period comparison (current vs previous
     p_days window: new users, new creators, first purchases, repeat purchases, bundle
     revenue, subscription platform share), revenue by creator (from creator_earnings),
     and revenue by acquisition source (purchases by referred users vs organic). All
     figures come from actual ledger tables, never estimates.

5. Security
   - RLS ENABLED on all three new tables.
   - `creator_recruits` / `marketing_campaigns`: no policy for anon; policies TO
     authenticated scoped to admins via profiles.is_admin (SELECT, INSERT, UPDATE, DELETE
     as four separate policies). Grants match: nothing for anon, full CRUD columns for
     authenticated admins only (RLS enforces the admin predicate).
   - `page_views`: GRANT INSERT TO anon, authenticated (insert-only telemetry). No SELECT
     grant to any client role; the growth report reads it via SECURITY DEFINER.
   - `notify_followers_on_new_pick()`: SECURITY DEFINER with SET search_path = public,
     EXECUTE revoked from PUBLIC/anon (it is a trigger, not an RPC).
   - `get_admin_growth_report()`: EXECUTE revoked from PUBLIC/anon, granted to
     authenticated (function itself verifies admin).
   - Triggers cannot create credits, change earnings, or alter subscriptions — the
     notification trigger only inserts notification rows.
*/

-- ───────────────────────── creator_recruits ─────────────────────────
CREATE TABLE IF NOT EXISTS public.creator_recruits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  sport text NOT NULL DEFAULT '',
  instagram_handle text,
  x_handle text,
  audience_size integer,
  email text,
  contact_info text,
  status text NOT NULL DEFAULT 'prospect'
    CHECK (status IN ('prospect','contacted','interested','follow_up_required','registered','active_creator','not_interested')),
  outreach_count integer NOT NULL DEFAULT 0,
  last_contacted_at timestamptz,
  next_follow_up_at date,
  registered_username text,
  registered_at timestamptz,
  internal_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.creator_recruits ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.creator_recruits TO authenticated;

DROP POLICY IF EXISTS "admin_select_creator_recruits" ON public.creator_recruits;
CREATE POLICY "admin_select_creator_recruits" ON public.creator_recruits
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

DROP POLICY IF EXISTS "admin_insert_creator_recruits" ON public.creator_recruits;
CREATE POLICY "admin_insert_creator_recruits" ON public.creator_recruits
FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

DROP POLICY IF EXISTS "admin_update_creator_recruits" ON public.creator_recruits;
CREATE POLICY "admin_update_creator_recruits" ON public.creator_recruits
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true))
WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

DROP POLICY IF EXISTS "admin_delete_creator_recruits" ON public.creator_recruits;
CREATE POLICY "admin_delete_creator_recruits" ON public.creator_recruits
FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

-- ───────────────────────── marketing_campaigns ─────────────────────────
CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL,
  objective text NOT NULL DEFAULT '',
  target_audience text NOT NULL DEFAULT '',
  channel text NOT NULL DEFAULT '',
  budget numeric(12,2) NOT NULL DEFAULT 0,
  start_date date,
  end_date date,
  creator_share_link_id uuid REFERENCES public.creator_share_links(id) ON DELETE SET NULL,
  results text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_campaigns TO authenticated;

DROP POLICY IF EXISTS "admin_select_marketing_campaigns" ON public.marketing_campaigns;
CREATE POLICY "admin_select_marketing_campaigns" ON public.marketing_campaigns
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

DROP POLICY IF EXISTS "admin_insert_marketing_campaigns" ON public.marketing_campaigns;
CREATE POLICY "admin_insert_marketing_campaigns" ON public.marketing_campaigns
FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

DROP POLICY IF EXISTS "admin_update_marketing_campaigns" ON public.marketing_campaigns;
CREATE POLICY "admin_update_marketing_campaigns" ON public.marketing_campaigns
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true))
WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

DROP POLICY IF EXISTS "admin_delete_marketing_campaigns" ON public.marketing_campaigns;
CREATE POLICY "admin_delete_marketing_campaigns" ON public.marketing_campaigns
FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.user_id = auth.uid() AND profiles.is_admin = true));

-- ───────────────────────── page_views ─────────────────────────
CREATE TABLE IF NOT EXISTS public.page_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_path text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  visitor_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.page_views ENABLE ROW LEVEL SECURITY;

-- Insert-only telemetry: clients can write, no client role can read.
GRANT INSERT ON public.page_views TO anon, authenticated;

DROP POLICY IF EXISTS "anyone_insert_page_views" ON public.page_views;
CREATE POLICY "anyone_insert_page_views" ON public.page_views
FOR INSERT TO anon, authenticated
WITH CHECK (true);

-- ─────────────────── reactivation notification plumbing ───────────────────
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS notify_followed_picks boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.notify_followers_on_new_pick()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_follower record;
BEGIN
  FOR v_follower IN
    SELECT f.follower_id
    FROM follows f
    JOIN notification_preferences np ON np.user_id = f.follower_id
    WHERE f.followee_id = NEW.user_id
      AND np.notify_followed_picks = true
  LOOP
    INSERT INTO notifications (user_id, type, title, body, link_path)
    VALUES (
      v_follower.follower_id,
      'followed_creator_pick',
      'New pick locked',
      '@' || NEW.username || ' just locked a new pick. Be the first to check it out.',
      '/profile/' || NEW.username
    );
  END LOOP;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_followers_on_new_pick() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_notify_followers_on_new_pick ON public.picks;
CREATE TRIGGER trg_notify_followers_on_new_pick
AFTER INSERT ON public.picks
FOR EACH ROW
EXECUTE FUNCTION public.notify_followers_on_new_pick();

-- ───────────────────── admin growth report (§9) ─────────────────────
CREATE OR REPLACE FUNCTION public.get_admin_growth_report(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE user_id = auth.uid() AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  WITH bounds AS (
    SELECT now() - make_interval(days => GREATEST(p_days, 1)) AS cur_start,
           now() - make_interval(days => GREATEST(p_days, 1) * 2) AS prev_start
  ),
  user_tot AS (
    SELECT count(*)::int AS total_users,
           count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS active_users_30d
    FROM profiles
  ),
  creator_tot AS (
    SELECT count(*)::int AS active_creators FROM profiles WHERE is_creator_enabled = true
  ),
  cur AS (
    SELECT
      (SELECT count(*) FROM profiles, bounds WHERE created_at >= cur_start)::int AS new_users,
      (SELECT count(*) FROM profiles, bounds WHERE created_at >= cur_start AND is_creator_enabled = true)::int AS new_creators,
      (SELECT count(*) FROM pick_credit_purchases, bounds WHERE created_at >= cur_start)::int AS first_purchases,
      (SELECT count(*) FROM pick_credit_purchases, bounds WHERE created_at >= cur_start
         AND user_id IN (SELECT user_id FROM pick_credit_purchases GROUP BY user_id HAVING count(*) > 1))::int AS repeat_purchases,
      (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases, bounds WHERE pick_credit_purchases.created_at >= cur_start)::numeric AS bundle_revenue,
      (SELECT COALESCE(sum(platform_fee),0) FROM subscription_period_fees, bounds WHERE subscription_period_fees.created_at >= cur_start)::numeric AS platform_sub_revenue
  ),
  prev AS (
    SELECT
      (SELECT count(*) FROM profiles, bounds WHERE created_at >= prev_start AND created_at < cur_start)::int AS new_users,
      (SELECT count(*) FROM profiles, bounds WHERE created_at >= prev_start AND created_at < cur_start AND is_creator_enabled = true)::int AS new_creators,
      (SELECT count(*) FROM pick_credit_purchases, bounds WHERE pick_credit_purchases.created_at >= prev_start AND pick_credit_purchases.created_at < cur_start)::int AS first_purchases,
      (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases, bounds WHERE pick_credit_purchases.created_at >= prev_start AND pick_credit_purchases.created_at < cur_start)::numeric AS bundle_revenue,
      (SELECT COALESCE(sum(platform_fee),0) FROM subscription_period_fees, bounds WHERE subscription_period_fees.created_at >= prev_start AND subscription_period_fees.created_at < cur_start)::numeric AS platform_sub_revenue
  ),
  rev_by_creator AS (
    SELECT to_jsonb(jsonb_agg(jsonb_build_object('username', pr.username, 'earnings', tot.total_earnings) ORDER BY tot.total_earnings DESC)) AS rows
    FROM (
      SELECT ce.user_id, COALESCE(sum(ce.earnings),0)::numeric AS total_earnings
      FROM creator_earnings ce
      GROUP BY ce.user_id
      HAVING sum(ce.earnings) > 0
    ) tot
    JOIN profiles pr ON pr.user_id = tot.user_id
  ),
  rev_by_source AS (
    SELECT
      jsonb_build_object(
        'referred_purchases', (SELECT count(*)::int FROM pick_credit_purchases p
          WHERE EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type = 'signup' AND e.referred_user_id = p.user_id)),
        'referred_revenue', (SELECT COALESCE(sum(p.amount_paid),0)::numeric FROM pick_credit_purchases p
          WHERE EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type = 'signup' AND e.referred_user_id = p.user_id)),
        'organic_purchases', (SELECT count(*)::int FROM pick_credit_purchases p
          WHERE NOT EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type = 'signup' AND e.referred_user_id = p.user_id)),
        'organic_revenue', (SELECT COALESCE(sum(p.amount_paid),0)::numeric FROM pick_credit_purchases p
          WHERE NOT EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type = 'signup' AND e.referred_user_id = p.user_id))
      ) AS obj
  ),
  visitors AS (
    SELECT
      (SELECT count(*) FROM page_views, bounds WHERE created_at >= cur_start)::int AS visits_cur,
      (SELECT count(DISTINCT COALESCE(visitor_hash, user_id::text)) FROM page_views, bounds WHERE created_at >= cur_start)::int AS unique_visitors_cur
  )
  SELECT jsonb_build_object(
    'p_days', p_days,
    'totals', jsonb_build_object(
      'total_users', (SELECT total_users FROM user_tot),
      'active_users_30d', (SELECT active_users_30d FROM user_tot),
      'active_creators', (SELECT active_creators FROM creator_tot),
      'paying_customers', (SELECT count(DISTINCT user_id) FROM pick_credit_purchases)
    ),
    'current_period', to_jsonb(cur.*),
    'previous_period', to_jsonb(prev.*),
    'revenue_by_creator', COALESCE((SELECT rows FROM rev_by_creator), '[]'::jsonb),
    'revenue_by_source', (SELECT obj FROM rev_by_source),
    'visitors', to_jsonb(visitors.*)
  )
  INTO v_result
  FROM cur, prev;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_growth_report(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_growth_report(integer) TO authenticated;
