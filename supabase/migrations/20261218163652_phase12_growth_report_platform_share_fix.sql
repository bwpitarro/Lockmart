/*
# Fix platform subscription revenue column in admin growth report

1. Summary
- The Phase 12 `get_admin_growth_report` function selected a `platform_fee`
  column from `subscription_period_fees`, which does not exist. The real
  LockMart-revenue column on that table is `platform_share` (the schema also
  carries gross, stripe_fee, net, creator_share).

2. Changes
- Recreates `get_admin_growth_report(integer)` with `sum(platform_share)` in
  both the current-period and previous-period subqueries. No logic changes.

3. Security (unchanged)
- Still SECURITY DEFINER, search_path = public, admin-only via the profiles
  admin check (raises NOT_AUTHORIZED). EXECUTE revoked from PUBLIC/anon,
  granted to authenticated.
*/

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
      (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees, bounds WHERE subscription_period_fees.created_at >= cur_start)::numeric AS platform_sub_revenue
  ),
  prev AS (
    SELECT
      (SELECT count(*) FROM profiles, bounds WHERE created_at >= prev_start AND created_at < cur_start)::int AS new_users,
      (SELECT count(*) FROM profiles, bounds WHERE created_at >= prev_start AND created_at < cur_start AND is_creator_enabled = true)::int AS new_creators,
      (SELECT count(*) FROM pick_credit_purchases, bounds WHERE pick_credit_purchases.created_at >= prev_start AND pick_credit_purchases.created_at < cur_start)::int AS first_purchases,
      (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases, bounds WHERE pick_credit_purchases.created_at >= prev_start AND pick_credit_purchases.created_at < cur_start)::numeric AS bundle_revenue,
      (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees, bounds WHERE subscription_period_fees.created_at >= prev_start AND subscription_period_fees.created_at < cur_start)::numeric AS platform_sub_revenue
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
