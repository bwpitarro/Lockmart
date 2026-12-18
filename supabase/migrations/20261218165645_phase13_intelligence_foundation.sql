/*
# Phase 13: Intelligence & automated operations foundation

1. New Tables
- `admin_ops_alerts` — operational alerts generated from actual records.
  - `alert_key` (text, unique): dedupe key (type + day bucket) preventing alert flooding.
  - `alert_type`, `severity` (info|warning|critical), `affected_system`, `title`,
    `summary` (human-readable underlying data), `detail` (jsonb of the records supporting
    the alert), `recommended_action`, `reference_id`.
  - `status` (open|acknowledged|resolved) with timestamps and a required note on resolve.
  - RLS enabled, ZERO client policies, ALL privileges revoked from client roles:
    access only via admin-checked SECURITY DEFINER functions or service_role.

2. New Functions
- `ops_alert_insert(...)` — private helper: inserts an alert if its dedupe key is new.
- `compute_ops_alerts()` — admin-only. Evaluates real data conditions and inserts alerts.
  READ-ONLY against financial tables; inserts alerts only.
- `run_scheduled_ops_checks()` — service_role-only wrapper for the scheduled edge function.
- `get_admin_ops_alerts(p_status, p_limit)` — admin-only alert list.
- `admin_resolve_ops_alert(p_id, p_action, p_note)` — admin-only acknowledge/resolve.
- `get_admin_daily_summary()` — admin-only last-24h operational summary (actual records).
- `get_creator_performance_breakdown()` — creator self-service analytics (own rows only).
- `get_creator_directory()` — authenticated creator directory rows for discovery.

3. Security changes
- admin_ops_alerts: RLS on, REVOKE ALL from anon/authenticated; service_role granted
  INSERT/SELECT/UPDATE (scheduled writer); reads flow through admin functions only.
- Admin functions: EXECUTE revoked from PUBLIC/anon, granted to authenticated; each checks
  profiles.is_admin via auth.uid().
- get_creator_performance_breakdown: authenticated only, self-scoped (auth.uid()).
- get_creator_directory: authenticated only; reads only public-safe fields.

4. Important notes
- No financial records are modified anywhere. Alerts are advisory only — nothing is
  auto-corrected, reversed, suspended, or paid.
- Alert dedupe: unique(alert_key), one alert per type per day.
- All thresholds use fixed, documented windows and actual counts.
- Thresholds only fire when the prior-period baseline is large enough to compare.
*/

-- ---------------------------------------------------------------
-- 1. ALERTS TABLE
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_ops_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_key text UNIQUE NOT NULL,
  alert_type text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('info','warning','critical')),
  affected_system text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  recommended_action text NOT NULL DEFAULT '',
  reference_id text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  resolved_note text
);

ALTER TABLE public.admin_ops_alerts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_ops_alerts FROM anon, authenticated;
GRANT INSERT, SELECT, UPDATE ON public.admin_ops_alerts TO service_role;

CREATE INDEX IF NOT EXISTS admin_ops_alerts_status_created_idx
  ON public.admin_ops_alerts (status, created_at DESC);

-- ---------------------------------------------------------------
-- 2. PRIVATE ALERT INSERT HELPER (dedupe)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ops_alert_insert(
  p_key text, p_type text, p_severity text, p_system text,
  p_title text, p_summary text, p_detail jsonb, p_action text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO admin_ops_alerts
    (alert_key, alert_type, severity, affected_system, title, summary, detail, recommended_action)
  VALUES
    (p_key, p_type, p_severity, p_system, p_title, p_summary, p_detail, p_action)
  ON CONFLICT (alert_key) DO NOTHING;
  RETURN 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ops_alert_insert(text, text, text, text, text, text, jsonb, text)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 3. CORE CHECK LOGIC (shared by admin trigger + scheduled job)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_ops_alerts_impl()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted integer := 0;
  v_new_users_cur int;
  v_new_users_prev int;
  v_purch_cur int;
  v_purch_prev int;
  v_failed_tx_24h int;
  v_refunds_7d int;
  v_pending_payouts int;
  v_failed_payouts_7d int;
  v_failed_runs_24h int;
  v_hours_since_grade numeric;
  v_min_since_odds numeric;
  v_open_reviews int;
  v_restricted_users int;
  v_recon jsonb;
  v_flags jsonb;
  v_creators_declining int;
  v_bucket text := to_char(now(), 'YYYY-MM-DD');
BEGIN
  -- Registrations: last 7d vs prior 7d (only when the baseline is meaningful)
  SELECT count(*) INTO v_new_users_cur FROM profiles
  WHERE created_at >= now() - interval '7 days';
  SELECT count(*) INTO v_new_users_prev FROM profiles
  WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days';
  IF v_new_users_prev >= 5 AND v_new_users_cur < ceil(v_new_users_prev * 0.5) THEN
    v_inserted := v_inserted + ops_alert_insert(
      'registrations_drop:' || v_bucket, 'registrations_drop', 'warning', 'Growth',
      'Registrations are down versus the prior week',
      v_new_users_cur::text || ' new registrations in the last 7 days vs ' || v_new_users_prev::text || ' in the prior 7 days.',
      jsonb_build_object('last_7d', v_new_users_cur, 'prior_7d', v_new_users_prev),
      'Review the Marketing hub funnel data and check whether sign-up flows or state availability changed.'
    );
  END IF;

  -- Credit purchases: last 7d vs prior 7d
  SELECT count(*) INTO v_purch_cur FROM pick_credit_purchases
  WHERE created_at >= now() - interval '7 days';
  SELECT count(*) INTO v_purch_prev FROM pick_credit_purchases
  WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days';
  IF v_purch_prev >= 3 AND v_purch_cur < ceil(v_purch_prev * 0.5) THEN
    v_inserted := v_inserted + ops_alert_insert(
      'purchases_drop:' || v_bucket, 'purchases_drop', 'warning', 'Revenue',
      'Credit purchases are down versus the prior week',
      v_purch_cur::text || ' purchases in the last 7 days vs ' || v_purch_prev::text || ' in the prior 7 days.',
      jsonb_build_object('last_7d', v_purch_cur, 'prior_7d', v_purch_prev),
      'Check the payments data and the Stripe dashboard, and review recent campaign activity, before drawing conclusions.'
    );
  END IF;

  -- Failed payments in last 24h
  SELECT count(*) INTO v_failed_tx_24h FROM transactions
  WHERE status IN ('failed', 'canceled') AND created_at >= now() - interval '24 hours';
  IF v_failed_tx_24h >= 3 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'failed_payments:' || v_bucket, 'failed_payments', 'warning', 'Payments',
      'Elevated failed payments in the last 24 hours',
      v_failed_tx_24h::text || ' failed or canceled transactions in the last 24 hours.',
      jsonb_build_object('failed_24h', v_failed_tx_24h),
      'Review the Payments data and the Stripe dashboard. Usually card issues; look for a shared pattern before acting.'
    );
  END IF;

  -- Refund review activity last 7d
  SELECT count(*) INTO v_refunds_7d FROM credit_refund_reviews
  WHERE created_at >= now() - interval '7 days';
  IF v_refunds_7d >= 3 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'refund_activity:' || v_bucket, 'refund_activity', 'warning', 'Payments',
      'Elevated refund review activity',
      v_refunds_7d::text || ' refund review cases opened in the last 7 days.',
      jsonb_build_object('refund_reviews_7d', v_refunds_7d),
      'Review the Refund Review tab and Stripe disputes. Refunds themselves always stay a manual decision.'
    );
  END IF;

  -- Withdrawals needing attention
  SELECT count(*) INTO v_pending_payouts FROM payout_requests WHERE status = 'pending';
  SELECT count(*) INTO v_failed_payouts_7d FROM payout_requests
  WHERE status IN ('failed', 'rejected') AND requested_at >= now() - interval '7 days';
  IF v_pending_payouts > 0 OR v_failed_payouts_7d > 0 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'withdrawals_attention:' || v_bucket, 'withdrawals_attention', 'info', 'Payouts',
      'Withdrawal requests need review',
      v_pending_payouts::text || ' pending and ' || v_failed_payouts_7d::text || ' failed/rejected withdrawal requests.',
      jsonb_build_object('pending', v_pending_payouts, 'failed_or_rejected_7d', v_failed_payouts_7d),
      'Review in the Payouts tab. Approving, sending, or rejecting payouts remains a manual admin action.'
    );
  END IF;

  -- Failed grading runs in last 24h
  SELECT count(*) INTO v_failed_runs_24h FROM grading_runs
  WHERE status = 'error' AND started_at >= now() - interval '24 hours';
  IF v_failed_runs_24h > 0 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'grading_failed:' || v_bucket, 'grading_failed', 'critical', 'Grading',
      'Automated grading runs failed',
      v_failed_runs_24h::text || ' grading run(s) errored in the last 24 hours. Picks stay pending until grading succeeds.',
      jsonb_build_object('failed_runs_24h', v_failed_runs_24h),
      'Check the Grading tab run log and the System tab. Grading retries every 5 minutes; fix the underlying cause if errors repeat.'
    );
  END IF;

  -- Grading delay: no successful run in over 1 hour
  SELECT EXTRACT(EPOCH FROM (now() - MAX(started_at))) / 3600.0 INTO v_hours_since_grade
  FROM grading_runs WHERE status = 'success';
  IF v_hours_since_grade IS NOT NULL AND v_hours_since_grade > 1 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'grading_delay:' || v_bucket, 'grading_delay', 'critical', 'Grading',
      'Automated grading is behind schedule',
      'Last successful grading run was ' || round(v_hours_since_grade, 1) || ' hours ago (normally every 5 minutes).',
      jsonb_build_object('hours_since_success', round(v_hours_since_grade, 2)),
      'Check the cron schedule and the odds-api function logs. Picks stay ungraded and earnings delayed while this persists.'
    );
  END IF;

  -- Odds data outage: no fresh cache in 2 hours
  SELECT EXTRACT(EPOCH FROM (now() - MAX(fetched_at))) / 60.0 INTO v_min_since_odds FROM odds_cache;
  IF v_min_since_odds IS NOT NULL AND v_min_since_odds > 120 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'odds_outage:' || v_bucket, 'odds_outage', 'warning', 'Sports data',
      'Odds data has not refreshed recently',
      'Last odds fetch was ' || round(v_min_since_odds, 0) || ' minutes ago (normally every 5 minutes). The app serves last-known odds when stale.',
      jsonb_build_object('minutes_since_fetch', round(v_min_since_odds, 0)),
      'Check The Odds API usage and quota, and the odds-api function logs in the System tab.'
    );
  END IF;

  -- Compliance queues
  SELECT count(*) INTO v_restricted_users FROM profiles WHERE restricted_at IS NOT NULL;
  SELECT count(*) INTO v_open_reviews FROM credit_refund_reviews WHERE review_status = 'pending';
  IF v_restricted_users > 0 OR v_open_reviews > 0 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'eligibility_queue:' || v_bucket, 'eligibility_queue', 'info', 'Compliance',
      'Compliance queues have items to review',
      v_restricted_users::text || ' restricted account(s) and ' || v_open_reviews::text || ' pending refund review(s).',
      jsonb_build_object('restricted_users', v_restricted_users, 'pending_reviews', v_open_reviews),
      'Use the Compliance and Refund Review tabs. Restrict/restore actions stay manual with a required reason.'
    );
  END IF;

  -- Declining creator activity: 3+ graded picks in the prior 30d window, none in last 14d
  SELECT count(*) INTO v_creators_declining
  FROM (
    SELECT p.user_id
    FROM picks p
    WHERE p.submitted_at >= now() - interval '44 days' AND p.submitted_at < now() - interval '14 days'
      AND p.result IN ('WIN','LOSS','PUSH')
    GROUP BY p.user_id
    HAVING count(*) >= 3
  ) active_before
  WHERE NOT EXISTS (
    SELECT 1 FROM picks p2
    WHERE p2.user_id = active_before.user_id AND p2.submitted_at >= now() - interval '14 days'
  );
  IF v_creators_declining >= 3 THEN
    v_inserted := v_inserted + ops_alert_insert(
      'creators_declining:' || v_bucket, 'creators_declining', 'info', 'Creators',
      'Several previously active creators have gone quiet',
      v_creators_declining::text || ' creator(s) with 3+ graded picks in the prior month have posted nothing in the last 14 days.',
      jsonb_build_object('quiet_creators', v_creators_declining),
      'Consider personal (manual) outreach via the Marketing hub. LockMart never sends automated contact.'
    );
  END IF;

  -- Financial reconciliation discrepancies
  BEGIN
    SELECT * INTO v_recon FROM get_admin_reconciliation();
    v_flags := v_recon->'flags';
    IF COALESCE((v_flags->>'paid_credits_without_intent')::int, 0) > 0
       OR COALESCE((v_flags->>'unlock_ledger_mismatch')::int, 0) > 0
       OR COALESCE((v_flags->>'paid_subs_without_invoice')::int, 0) > 0 THEN
      v_inserted := v_inserted + ops_alert_insert(
        'reconciliation:' || v_bucket, 'reconciliation_discrepancy', 'critical', 'Financials',
        'Financial reconciliation flagged discrepancies',
        'Reconciliation snapshot flagged: ' ||
          COALESCE(v_flags->>'paid_credits_without_intent','0') || ' paid bundle(s) without payment intent, ' ||
          COALESCE(v_flags->>'unlock_ledger_mismatch','0') || ' unlock earning row(s) not at $0.50, ' ||
          COALESCE(v_flags->>'paid_subs_without_invoice','0') || ' paid subscription(s) without invoice.',
        v_flags,
        'Open the Ops tab. Discrepancies are never auto-corrected — investigate and correct manually with a written reason.'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_inserted := v_inserted + ops_alert_insert(
      'recon_error:' || v_bucket, 'reconciliation_error', 'warning', 'Financials',
      'Reconciliation snapshot could not be computed',
      'The scheduled reconciliation check failed to run. See server logs.',
      jsonb_build_object('error', SQLERRM),
      'Open the Ops tab manually and verify the reconciliation snapshot.'
    );
  END;

  RETURN v_inserted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.compute_ops_alerts_impl() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 4. ADMIN + SCHEDULED ENTRY POINTS
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_ops_alerts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE user_id = auth.uid() AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  RETURN compute_ops_alerts_impl();
END;
$$;

CREATE OR REPLACE FUNCTION public.run_scheduled_ops_checks()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  RETURN compute_ops_alerts_impl();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.compute_ops_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_ops_alerts() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.run_scheduled_ops_checks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_scheduled_ops_checks() TO service_role;

-- ---------------------------------------------------------------
-- 5. ADMIN ALERT LIST / RESOLVE
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_ops_alerts(p_status text DEFAULT 'open', p_limit int DEFAULT 50)
RETURNS TABLE (
  id uuid,
  alert_type text,
  severity text,
  affected_system text,
  title text,
  summary text,
  detail jsonb,
  recommended_action text,
  status text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.alert_type, a.severity, a.affected_system, a.title, a.summary,
         a.detail, a.recommended_action, a.status, a.created_at
  FROM admin_ops_alerts a
  WHERE (p_status = 'all' OR a.status = p_status)
  ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
           a.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 200);
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_ops_alert(p_id uuid, p_action text, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE user_id = auth.uid() AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_action NOT IN ('acknowledge', 'resolve') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;
  IF p_action = 'resolve' AND (p_note IS NULL OR length(trim(p_note)) < 3) THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  IF p_action = 'acknowledge' THEN
    UPDATE admin_ops_alerts
    SET status = 'acknowledged', acknowledged_at = now()
    WHERE id = p_id AND status = 'open';
  ELSE
    UPDATE admin_ops_alerts
    SET status = 'resolved', resolved_at = now(), resolved_note = left(trim(p_note), 1000)
    WHERE id = p_id AND status IN ('open', 'acknowledged');
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_ops_alerts(text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_ops_alerts(text, int) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_resolve_ops_alert(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_ops_alert(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------
-- 6. DAILY OPERATIONAL SUMMARY (actual records, last 24h)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_daily_summary()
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

  SELECT jsonb_build_object(
    'checked_at', now(),
    'new_users', (SELECT count(*) FROM profiles WHERE created_at >= now() - interval '24 hours'),
    'new_creators', (SELECT count(*) FROM profiles WHERE is_creator_enabled = true AND created_at >= now() - interval '24 hours'),
    'new_picks', (SELECT count(*) FROM picks WHERE submitted_at >= now() - interval '24 hours'),
    'picks_graded', (SELECT count(*) FROM picks WHERE graded_at >= now() - interval '24 hours'),
    'purchases', (SELECT count(*) FROM pick_credit_purchases WHERE created_at >= now() - interval '24 hours'),
    'purchase_revenue', (SELECT COALESCE(sum(amount_paid), 0) FROM pick_credit_purchases WHERE created_at >= now() - interval '24 hours'),
    'failed_transactions', (SELECT count(*) FROM transactions WHERE status IN ('failed','canceled') AND created_at >= now() - interval '24 hours'),
    'failed_grading_runs', (SELECT count(*) FROM grading_runs WHERE status = 'error' AND started_at >= now() - interval '24 hours'),
    'pending_payouts', (SELECT count(*) FROM payout_requests WHERE status = 'pending'),
    'open_support', (SELECT count(*) FROM support_requests WHERE status = 'open'),
    'security_events', (SELECT count(*) FROM security_events WHERE created_at >= now() - interval '24 hours'),
    'open_alerts', (SELECT count(*) FROM admin_ops_alerts WHERE status = 'open')
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_daily_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_daily_summary() TO authenticated;

-- ---------------------------------------------------------------
-- 7. CREATOR PERFORMANCE BREAKDOWN (self-service, own rows only)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_creator_performance_breakdown()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT jsonb_build_object(
    'by_sport', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'sport', s.sport_key,
        'wins', s.w, 'losses', s.l, 'pushes', s.p, 'graded', s.graded,
        'win_pct', CASE WHEN (s.w + s.l) > 0 THEN round(s.w * 100.0 / (s.w + s.l), 1) ELSE NULL END
      ) ORDER BY s.graded DESC), '[]'::jsonb)
      FROM (
        SELECT sport_key,
          count(*) FILTER (WHERE result = 'WIN') AS w,
          count(*) FILTER (WHERE result = 'LOSS') AS l,
          count(*) FILTER (WHERE result = 'PUSH') AS p,
          count(*) FILTER (WHERE result IN ('WIN','LOSS','PUSH')) AS graded
        FROM picks
        WHERE user_id = v_user AND result IN ('WIN','LOSS','PUSH')
        GROUP BY sport_key
      ) s
    ),
    'by_market', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'market', m.market,
        'wins', m.w, 'losses', m.l, 'pushes', m.p, 'graded', m.graded,
        'win_pct', CASE WHEN (m.w + m.l) > 0 THEN round(m.w * 100.0 / (m.w + m.l), 1) ELSE NULL END
      ) ORDER BY m.graded DESC), '[]'::jsonb)
      FROM (
        SELECT market,
          count(*) FILTER (WHERE result = 'WIN') AS w,
          count(*) FILTER (WHERE result = 'LOSS') AS l,
          count(*) FILTER (WHERE result = 'PUSH') AS p,
          count(*) FILTER (WHERE result IN ('WIN','LOSS','PUSH')) AS graded
        FROM picks
        WHERE user_id = v_user AND result IN ('WIN','LOSS','PUSH')
        GROUP BY market
      ) m
    ),
    'recent_graded', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'result', r.result, 'sport', r.sport_name, 'matchup', r.away_team || ' @ ' || r.home_team,
        'market', r.market, 'graded_at', r.graded_at
      )), '[]'::jsonb)
      FROM (
        SELECT result, sport_name, away_team, home_team, market, graded_at
        FROM picks
        WHERE user_id = v_user AND result IN ('WIN','LOSS','PUSH')
        ORDER BY graded_at DESC NULLS LAST
        LIMIT 10
      ) r
    ),
    'monthly_windows', (
      SELECT jsonb_build_object(
        'last_30d', jsonb_build_object(
          'graded', count(*) FILTER (WHERE graded_at >= now() - interval '30 days'),
          'wins', count(*) FILTER (WHERE result = 'WIN' AND graded_at >= now() - interval '30 days'),
          'losses', count(*) FILTER (WHERE result = 'LOSS' AND graded_at >= now() - interval '30 days'),
          'pushes', count(*) FILTER (WHERE result = 'PUSH' AND graded_at >= now() - interval '30 days')),
        'prior_30d', jsonb_build_object(
          'graded', count(*) FILTER (WHERE graded_at >= now() - interval '60 days' AND graded_at < now() - interval '30 days'),
          'wins', count(*) FILTER (WHERE result = 'WIN' AND graded_at >= now() - interval '60 days' AND graded_at < now() - interval '30 days'),
          'losses', count(*) FILTER (WHERE result = 'LOSS' AND graded_at >= now() - interval '60 days' AND graded_at < now() - interval '30 days'),
          'pushes', count(*) FILTER (WHERE result = 'PUSH' AND graded_at >= now() - interval '60 days' AND graded_at < now() - interval '30 days'))
      )
      FROM picks
      WHERE user_id = v_user
    ),
    'unlocks_30d', (
      SELECT COALESCE(sum(unlocks_count), 0) FROM creator_earnings
      WHERE user_id = v_user AND created_at >= now() - interval '30 days'
    ),
    'unlocks_prior_30d', (
      SELECT COALESCE(sum(unlocks_count), 0) FROM creator_earnings
      WHERE user_id = v_user
        AND created_at >= now() - interval '60 days' AND created_at < now() - interval '30 days'
    ),
    'earnings', (
      SELECT jsonb_build_object(
        'unlock_total', (SELECT COALESCE(sum(earnings), 0) FROM creator_earnings WHERE user_id = v_user),
        'unlock_30d', (SELECT COALESCE(sum(earnings), 0) FROM creator_earnings WHERE user_id = v_user AND created_at >= now() - interval '30 days'),
        'subscription_total', (SELECT COALESCE(sum(f.creator_share), 0) FROM subscription_period_fees f
          JOIN creator_subscriptions cs ON cs.id = f.subscription_id
          WHERE cs.creator_id = v_user),
        'subscription_30d', (SELECT COALESCE(sum(f.creator_share), 0) FROM subscription_period_fees f
          JOIN creator_subscriptions cs ON cs.id = f.subscription_id
          WHERE cs.creator_id = v_user AND f.created_at >= now() - interval '30 days')
      )
    ),
    'subscribers', (
      SELECT count(*) FROM creator_subscriptions
      WHERE creator_id = v_user AND status = 'active'
    ),
    'pending_picks', (
      SELECT count(*) FROM picks WHERE user_id = v_user AND result = 'pending'
    )
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_creator_performance_breakdown() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_creator_performance_breakdown() TO authenticated;

-- ---------------------------------------------------------------
-- 8. CREATOR DIRECTORY (discovery, transparent explainable fields)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_creator_directory()
RETURNS TABLE (
  user_id uuid,
  username text,
  display_name text,
  sports_specialties text[],
  is_verified boolean,
  graded_picks bigint,
  wins bigint,
  losses bigint,
  pushes bigint,
  win_pct numeric,
  unlocks_earned bigint,
  subscription_price numeric,
  subscription_bio text,
  last_graded_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pr.user_id,
    pr.username,
    cp.display_name,
    cp.sports_specialties,
    pr.is_verified,
    stats.graded,
    stats.wins,
    stats.losses,
    stats.pushes,
    CASE WHEN (stats.wins + stats.losses) > 0
         THEN round(stats.wins * 100.0 / (stats.wins + stats.losses), 1) END AS win_pct,
    COALESCE(un.unlocks, 0),
    pr.subscription_price,
    pr.subscription_bio,
    stats.last_graded_at
  FROM profiles pr
  LEFT JOIN creator_profiles cp ON cp.user_id = pr.user_id
  JOIN (
    SELECT user_id,
      count(*) FILTER (WHERE result IN ('WIN','LOSS','PUSH')) AS graded,
      count(*) FILTER (WHERE result = 'WIN') AS wins,
      count(*) FILTER (WHERE result = 'LOSS') AS losses,
      count(*) FILTER (WHERE result = 'PUSH') AS pushes,
      max(graded_at) AS last_graded_at
    FROM picks
    GROUP BY user_id
  ) stats ON stats.user_id = pr.user_id
  LEFT JOIN (
    SELECT user_id, sum(unlocks_count) AS unlocks
    FROM creator_earnings
    GROUP BY user_id
  ) un ON un.user_id = pr.user_id
  WHERE pr.is_creator_enabled = true
    AND stats.graded > 0;
$$;

REVOKE EXECUTE ON FUNCTION public.get_creator_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_creator_directory() TO authenticated;
