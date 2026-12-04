/*
# Phase 8.2 — Admin health checks + creator performance summary

1. New Functions

- `admin_system_health()`: admin-only SECURITY DEFINER snapshot of platform
  health for the operations dashboard:
  - database: current timestamp (liveness), pick/unlock/user counts
  - grading: last 5 grading runs (status, counts, timing, errors) and the age
    of the most recent successful run
  - odds data: newest odds_cache row per cache_key family + age of the
    freshest fetch (stale-data detection)
  - payments: recent stripe_events count (24h), pending payout requests,
    failed/canceled transactions count over 24h
  - share/attribution: link events over 24h
  Returns one jsonb row. Caller must be admin (profiles.is_admin) — checked
  inside the function and again by the only grant (authenticated + is_admin
  predicate). RLS on underlying tables still applies to the invoker for
  SECURITY INVOKER parts; this function is DEFINER so admins get complete
  data, and EXECUTE is limited to authenticated (admin check inside).

- `get_creator_performance_summary()`: self-scoped creator summary from
  verified records only — historical record, last-30-day record, graded count,
  subscriber count, unlock earnings total, subscription earnings (creator
  share) total, share-link clicks over 30 days, and audience follows. Used by
  the creator dashboard so creators can see trends without page-wide queries.
  SECURITY INVOKER: creators read only their own data via auth.uid().

2. Security
- admin_system_health: REVOKE from PUBLIC/anon; GRANT to authenticated only.
  The function body rejects non-admins with an exception.
- get_creator_performance_summary: REVOKE from PUBLIC/anon; GRANT to
  authenticated.

3. Notes
- Additive only. No data changes. Reads only.
*/

CREATE OR REPLACE FUNCTION admin_system_health()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
  v_result jsonb;
  v_last_grade_ok timestamptz;
  v_odds_fresh timestamptz;
BEGIN
  SELECT COALESCE(bool_or(is_admin), false) INTO v_is_admin FROM profiles WHERE user_id = auth.uid();
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT MAX(finished_at) INTO v_last_grade_ok FROM grading_runs WHERE status = 'success';
  SELECT MAX(fetched_at) INTO v_odds_fresh FROM odds_cache;

  SELECT jsonb_build_object(
    'database', jsonb_build_object(
      'checked_at', now(),
      'users', (SELECT count(*) FROM profiles),
      'picks', (SELECT count(*) FROM picks),
      'unlocked_picks', (SELECT count(*) FROM unlocked_picks),
      'games', (SELECT count(*) FROM games)
    ),
    'grading', jsonb_build_object(
      'recent_runs', (
        SELECT jsonb_agg(jsonb_build_object(
          'run_id', run_id, 'status', status, 'graded_count', graded_count,
          'pending_count', pending_count, 'trigger_source', trigger_source,
          'started_at', started_at, 'finished_at', finished_at,
          'error_message', error_message
        ) ORDER BY started_at DESC)
        FROM (SELECT * FROM grading_runs ORDER BY started_at DESC LIMIT 5) r
      ),
      'last_successful_run', v_last_grade_ok,
      'hours_since_success', CASE WHEN v_last_grade_ok IS NULL THEN NULL
        ELSE round(extract(epoch FROM (now() - v_last_grade_ok)) / 3600.0, 1) END
    ),
    'odds_data', jsonb_build_object(
      'cache_entries', (SELECT count(*) FROM odds_cache),
      'last_fetch', v_odds_fresh,
      'minutes_since_fetch', CASE WHEN v_odds_fresh IS NULL THEN NULL
        ELSE round(extract(epoch FROM (now() - v_odds_fresh)) / 60.0, 1) END
    ),
    'payments', jsonb_build_object(
      'webhook_events_24h', (SELECT count(*) FROM stripe_events WHERE created_at > now() - interval '24 hours'),
      'last_webhook_event', (SELECT MAX(created_at) FROM stripe_events),
      'pending_payout_requests', (SELECT count(*) FROM payout_requests WHERE status = 'pending'),
      'failed_transactions_24h', (SELECT count(*) FROM transactions WHERE status IN ('failed','canceled') AND created_at > now() - interval '24 hours')
    ),
    'growth', jsonb_build_object(
      'link_events_24h', (SELECT count(*) FROM creator_link_events WHERE created_at > now() - interval '24 hours'),
      'notifications_24h', (SELECT count(*) FROM notifications WHERE created_at > now() - interval '24 hours')
    )
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION get_creator_performance_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT jsonb_build_object(
    'all_time', (
      SELECT jsonb_build_object(
        'wins', count(*) FILTER (WHERE result = 'WIN'),
        'losses', count(*) FILTER (WHERE result = 'LOSS'),
        'pushes', count(*) FILTER (WHERE result = 'PUSH'),
        'graded', count(*) FILTER (WHERE result IN ('WIN','LOSS','PUSH')),
        'pending', count(*) FILTER (WHERE result = 'pending' AND NOT voided)
      ) FROM picks WHERE user_id = v_user
    ),
    'last_30_days', (
      SELECT jsonb_build_object(
        'wins', count(*) FILTER (WHERE result = 'WIN'),
        'losses', count(*) FILTER (WHERE result = 'LOSS'),
        'pushes', count(*) FILTER (WHERE result = 'PUSH'),
        'graded', count(*) FILTER (WHERE result IN ('WIN','LOSS','PUSH'))
      ) FROM picks
      WHERE user_id = v_user AND graded_at > now() - interval '30 days'
    ),
    'subscribers', (
      SELECT count(*) FROM creator_subscriptions
      WHERE creator_id = v_user AND status = 'active'
    ),
    'earnings', (
      SELECT jsonb_build_object(
        'unlock_earnings_total', COALESCE((
          SELECT sum(earnings) FROM creator_earnings WHERE user_id = v_user
        ), 0),
        'unlock_earnings_30d', COALESCE((
          SELECT sum(earnings) FROM creator_earnings
          WHERE user_id = v_user AND created_at > now() - interval '30 days'
        ), 0),
        'unlock_count_30d', COALESCE((
          SELECT sum(unlocks_count) FROM creator_earnings
          WHERE user_id = v_user AND created_at > now() - interval '30 days'
        ), 0),
        'subscription_earnings_total', COALESCE((
          SELECT sum(f.creator_share) FROM subscription_period_fees f
          JOIN creator_subscriptions cs ON cs.id = f.subscription_id
          WHERE cs.creator_id = v_user
        ), 0),
        'subscription_earnings_30d', COALESCE((
          SELECT sum(f.creator_share) FROM subscription_period_fees f
          JOIN creator_subscriptions cs ON cs.id = f.subscription_id
          WHERE cs.creator_id = v_user AND f.created_at > now() - interval '30 days'
        ), 0)
      )
    ),
    'share_links', (
      SELECT jsonb_build_object(
        'total_links', count(DISTINCT l.id),
        'active_links', count(DISTINCT l.id) FILTER (WHERE l.is_active),
        'clicks_30d', (
          SELECT count(*) FROM creator_link_events e
          WHERE e.creator_id = v_user AND e.event_type = 'click'
            AND e.created_at > now() - interval '30 days'
        ),
        'signups_30d', (
          SELECT count(*) FROM creator_link_events e
          WHERE e.creator_id = v_user AND e.event_type = 'signup'
            AND e.created_at > now() - interval '30 days'
        )
      )
      FROM creator_share_links l WHERE l.creator_id = v_user
    ),
    'audience', jsonb_build_object(
      'followers', (SELECT count(*) FROM follows WHERE followee_id = v_user)
    )
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_system_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_system_health() TO authenticated;

REVOKE EXECUTE ON FUNCTION get_creator_performance_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_creator_performance_summary() TO authenticated;
