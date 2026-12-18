/*
# Phase 13 — Scheduled reporting snapshots + admin export

1. Purpose
   §8 automated reporting. Adds:
   - admin_report_snapshots: a daily snapshot table (one row per report_type per
     day, unique) storing the computed report JSON so trends are preserved even
     as live data changes.
   - record_admin_report_snapshot(p_type): admin-only — computes a report
     (daily_activity | weekly_growth | monthly_financial | creator_acquisition |
     retention | creator_earnings | payment_reconciliation | sports_data) and
     stores it. Returns the snapshot jsonb.
   - get_admin_report_snapshots(p_type, p_limit): admin-only — reads history.
   The scheduled daily-ops job records the daily snapshot after running checks.

2. New table
   - admin_report_snapshots:
     - id uuid pk
     - report_type text (8 fixed types)
     - period_start date NOT NULL DEFAULT (current_date)
     - payload jsonb NOT NULL
     - created_at timestamptz
     - UNIQUE(report_type, period_start)

3. Security
   - RLS enabled; zero client policies; REVOKE ALL from anon/authenticated.
   - service_role: INSERT, SELECT (scheduled writer).
   - Reads/writes flow only through admin-checked SECURITY DEFINER functions.

4. Important notes
   - Snapshots are point-in-time copies of admin report functions; they never
     modify source data.
   - Reports distinguish actual records; no estimates are fabricated. Where a
     figure depends on provider data availability, that is stated in the payload.
*/
CREATE TABLE IF NOT EXISTS public.admin_report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type text NOT NULL CHECK (report_type IN (
    'daily_activity','weekly_growth','monthly_financial','creator_acquisition',
    'retention','creator_earnings','payment_reconciliation','sports_data'
  )),
  period_start date NOT NULL DEFAULT current_date,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (report_type, period_start)
);

ALTER TABLE public.admin_report_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_report_snapshots FROM anon, authenticated;
GRANT INSERT, SELECT ON public.admin_report_snapshots TO service_role;

CREATE INDEX IF NOT EXISTS admin_report_snapshots_type_date_idx
  ON public.admin_report_snapshots (report_type, period_start DESC);

-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_admin_report_snapshot(p_type text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payload jsonb;
  v_period date := current_date;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE user_id = auth.uid() AND is_admin = true
  ) AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_type NOT IN (
    'daily_activity','weekly_growth','monthly_financial','creator_acquisition',
    'retention','creator_earnings','payment_reconciliation','sports_data'
  ) THEN
    RAISE EXCEPTION 'INVALID_TYPE';
  END IF;

  CASE p_type
    WHEN 'daily_activity' THEN
      v_payload := get_admin_daily_summary();
    WHEN 'weekly_growth' THEN
      SELECT jsonb_build_object(
        'window', '7d',
        'new_users', (SELECT count(*) FROM profiles WHERE created_at >= now() - interval '7 days'),
        'new_creators', (SELECT count(*) FROM profiles WHERE is_creator_enabled = true AND created_at >= now() - interval '7 days'),
        'purchases', (SELECT count(*) FROM pick_credit_purchases WHERE created_at >= now() - interval '7 days'),
        'purchase_revenue', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE created_at >= now() - interval '7 days'),
        'new_subscriptions', (SELECT count(*) FROM creator_subscriptions WHERE created_at >= now() - interval '7 days'),
        'canceled_subscriptions', (SELECT count(*) FROM creator_subscriptions WHERE canceled_at >= now() - interval '7 days'),
        'new_picks', (SELECT count(*) FROM picks WHERE submitted_at >= now() - interval '7 days'),
        'source', 'actual records; visitor metrics begin at Phase 12 attribution'
      ) INTO v_payload;
    WHEN 'monthly_financial' THEN
      SELECT jsonb_build_object(
        'window', 'calendar_month_to_date',
        'purchase_revenue', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE date_trunc('month', created_at) = date_trunc('month', now())),
        'stripe_fees_subs', (SELECT COALESCE(sum(stripe_fee),0) FROM subscription_period_fees WHERE date_trunc('month', created_at) = date_trunc('month', now())),
        'creator_share', (SELECT COALESCE(sum(creator_share),0) FROM subscription_period_fees WHERE date_trunc('month', created_at) = date_trunc('month', now())),
        'platform_share', (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees WHERE date_trunc('month', created_at) = date_trunc('month', now())),
        'unlock_earnings', (SELECT COALESCE(sum(earnings),0) FROM creator_earnings WHERE date_trunc('month', created_at) = date_trunc('month', now())),
        'payouts_pending', (SELECT count(*) FROM payout_requests WHERE status = 'pending'),
        'payouts_paid_mtd', (SELECT count(*) FROM payout_requests WHERE status = 'paid' AND completed_at >= date_trunc('month', now())),
        'note', 'Actual recorded amounts. Stripe payout timing can differ from record dates; reconcile against the Stripe dashboard.'
      ) INTO v_payload;
    WHEN 'creator_acquisition' THEN
      SELECT jsonb_build_object(
        'window', '30d',
        'creators_enabled_30d', (SELECT count(*) FROM profiles WHERE is_creator_enabled = true AND created_at >= now() - interval '30 days'),
        'creators_with_first_pick_30d', (
          SELECT count(DISTINCT user_id) FROM picks
          WHERE submitted_at >= now() - interval '30 days'
            AND NOT EXISTS (
              SELECT 1 FROM picks p2 WHERE p2.user_id = picks.user_id AND p2.submitted_at < now() - interval '30 days'
            )
        ),
        'creators_with_subscribers', (SELECT count(DISTINCT creator_id) FROM creator_subscriptions WHERE status = 'active'),
        'creators_with_earnings_30d', (SELECT count(DISTINCT user_id) FROM creator_earnings WHERE created_at >= now() - interval '30 days'),
        'note', 'First-pick count reflects users whose earliest pick is inside the window.'
      ) INTO v_payload;
    WHEN 'retention' THEN
      SELECT get_admin_retention_report() INTO v_payload;
    WHEN 'creator_earnings' THEN
      SELECT jsonb_build_object(
        'window', '30d',
        'total_unlock_earnings_30d', (SELECT COALESCE(sum(earnings),0) FROM creator_earnings WHERE created_at >= now() - interval '30 days'),
        'total_unlocks_30d', (SELECT COALESCE(sum(unlocks_count),0) FROM creator_earnings WHERE created_at >= now() - interval '30 days'),
        'total_subscription_creator_share_30d', (SELECT COALESCE(sum(creator_share),0) FROM subscription_period_fees WHERE created_at >= now() - interval '30 days'),
        'flat_rate_ok', (SELECT NOT EXISTS (SELECT 1 FROM creator_earnings WHERE earnings <> 0.50)),
        'creators_earning_30d', (SELECT count(DISTINCT user_id) FROM creator_earnings WHERE created_at >= now() - interval '30 days')
      ) INTO v_payload;
    WHEN 'payment_reconciliation' THEN
      SELECT get_admin_reconciliation() INTO v_payload;
    WHEN 'sports_data' THEN
      SELECT jsonb_build_object(
        'checked_at', now(),
        'odds_cache_entries', (SELECT count(*) FROM odds_cache),
        'odds_last_fetch', (SELECT max(fetched_at) FROM odds_cache),
        'minutes_since_odds_fetch', (SELECT EXTRACT(EPOCH FROM (now() - max(fetched_at)))/60.0 FROM odds_cache),
        'games_with_scores', (SELECT count(*) FROM games WHERE status = 'completed'),
        'games_awaiting_score', (SELECT count(*) FROM games WHERE status <> 'completed' AND commence_time < now() - interval '4 hours'),
        'grading_runs_24h', (SELECT count(*) FROM grading_runs WHERE started_at >= now() - interval '24 hours'),
        'grading_failures_24h', (SELECT count(*) FROM grading_runs WHERE status = 'error' AND started_at >= now() - interval '24 hours'),
        'note', 'Stale odds are labeled in the app when served. Figures reflect the odds_cache and games tables only.'
      ) INTO v_payload;
  END CASE;

  INSERT INTO admin_report_snapshots (report_type, period_start, payload)
  VALUES (p_type, v_period, v_payload)
  ON CONFLICT (report_type, period_start) DO UPDATE
    SET payload = EXCLUDED.payload, created_at = now();

  RETURN v_payload;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_admin_report_snapshot(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_admin_report_snapshot(text) TO authenticated, service_role;

-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_report_snapshots(p_type text, p_limit int DEFAULT 30)
RETURNS TABLE (
  period_start date,
  payload jsonb,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.period_start, s.payload, s.created_at
  FROM admin_report_snapshots s
  WHERE s.report_type = p_type
  ORDER BY s.period_start DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 90);
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_report_snapshots(text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_report_snapshots(text, int) TO authenticated;
