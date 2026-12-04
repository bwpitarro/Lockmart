/*
# Phase 8.2 (rev 2) — Fix get_creator_performance_summary grant issue

1. Problem
`get_creator_performance_summary()` is SECURITY INVOKER and reads
`creator_link_events`, which (by Phase 7 design) grants no SELECT to
`authenticated`. Any creator calling the summary hits 42501.

2. Fix
Make the function SECURITY DEFINER (it already scopes every query to
auth.uid(), which cannot be forged by parameters) and grant it to
authenticated only. Ownership scoping is preserved by the v_user predicate in
every subquery; the definer grant does not widen what a caller can read
because every statement filters on v_user = auth.uid().

Also drop the dead `graded_cnt`/`dummy` remnants are not present here — this
migration only replaces the one function.

3. Security
- Still REVOKE from PUBLIC/anon, GRANT to authenticated.
- Every read is scoped to auth.uid(); non-authenticated callers raise.
*/

CREATE OR REPLACE FUNCTION get_creator_performance_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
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

REVOKE EXECUTE ON FUNCTION get_creator_performance_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_creator_performance_summary() TO authenticated;
