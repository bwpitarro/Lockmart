/*
# Phase 7 (3/4): Admin growth analytics + promo content functions

1. Functions
- get_admin_growth_metrics(): admin-only jsonb aggregates — users (total/new today/week/month), creators (total/new), purchases (count, paying users, bundle revenue), subscriptions (active count, platform vs creator revenue), subscription fees (creator share, platform share, stripe fees), creator fund earned, share-link events (clicks/signups/purchases/subscriptions), activity (unlocking users, membership rows), activation and registration-to-purchase rates.
- get_creator_promo_stats(): creator's own verified record (wins/losses/pushes/graded count/win pct/username/display name) for promo graphics — pushes excluded from win pct, matching leaderboard math.
- get_platform_promo_content(): public read of active promo blocks, newest first.
- admin_set_promo_content(...): admin-only upsert of promo blocks by key.
2. Security
- All SECURITY DEFINER, search_path pinned.
- Admin functions check is_admin() and are revoked from PUBLIC/anon/authenticated, granted only to authenticated (which still passes the internal admin check).
- get_creator_promo_stats is authenticated-only, self-scoped.
- No private user data is returned by any of these functions — aggregates only.
3. Note
- creator_earnings value column is `earnings` (no source column; unlock earnings are the only rows in this table, subscription revenue lives in subscription_period_fees).
*/

CREATE OR REPLACE FUNCTION public.get_admin_growth_metrics()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
STABLE
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  WITH
  user_counts AS (
    SELECT
      count(*)::int AS total_users,
      count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int AS new_today,
      count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new_week,
      count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS new_month
    FROM profiles
  ),
  creator_counts AS (
    SELECT
      count(*)::int AS total_creators,
      count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new_creators_week,
      count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS new_creators_month
    FROM profiles WHERE is_creator_enabled = true
  ),
  purchase_stats AS (
    SELECT
      count(*)::int AS total_purchases,
      count(DISTINCT user_id)::int AS paying_users,
      COALESCE(sum(amount_paid) FILTER (WHERE created_at >= now() - interval '30 days'), 0)::numeric AS revenue_bundles_30d,
      COALESCE(sum(amount_paid), 0)::numeric AS revenue_bundles_total
    FROM pick_credit_purchases
  ),
  sub_stats AS (
    SELECT
      count(*)::int AS total_subscriptions,
      count(DISTINCT subscriber_id)::int AS subscribing_users,
      COALESCE(sum(platform_fee), 0)::numeric AS platform_revenue_subs,
      COALESCE(sum(creator_payout), 0)::numeric AS creator_revenue_subs
    FROM creator_subscriptions WHERE status = 'active'
  ),
  fee_stats AS (
    SELECT
      COALESCE(sum(creator_share), 0)::numeric AS creator_share_total,
      COALESCE(sum(platform_share), 0)::numeric AS platform_share_total,
      COALESCE(sum(stripe_fee), 0)::numeric AS stripe_fees_total
    FROM subscription_period_fees
  ),
  fund_stats AS (
    SELECT COALESCE(sum(earnings), 0)::numeric AS fund_earned_total
    FROM creator_earnings
  ),
  link_stats AS (
    SELECT
      count(*) FILTER (WHERE event_type = 'click')::int AS link_clicks,
      count(*) FILTER (WHERE event_type = 'signup')::int AS link_signups,
      count(*) FILTER (WHERE event_type = 'first_purchase')::int AS link_purchases,
      count(*) FILTER (WHERE event_type = 'subscription')::int AS link_subscriptions
    FROM creator_link_events
  ),
  uniques AS (
    SELECT
      (SELECT count(DISTINCT user_id) FROM unlocked_picks)::int AS unlocking_users,
      (SELECT count(*) FROM user_memberships)::int AS membership_rows
  )
  SELECT jsonb_build_object(
    'users', to_jsonb(user_counts.*),
    'creators', to_jsonb(creator_counts.*),
    'purchases', to_jsonb(purchase_stats.*),
    'subscriptions', to_jsonb(sub_stats.*),
    'fees', to_jsonb(fee_stats.*),
    'fund', to_jsonb(fund_stats.*),
    'links', to_jsonb(link_stats.*),
    'activity', to_jsonb(uniques.*),
    'activation_rate', CASE
      WHEN (SELECT total_users FROM user_counts) = 0 THEN 0
      ELSE round((SELECT total_creators FROM creator_counts)::numeric /
           (SELECT total_users FROM user_counts) * 100, 1)
    END,
    'reg_to_purchase_rate', CASE
      WHEN (SELECT total_users FROM user_counts) = 0 THEN 0
      ELSE round((SELECT paying_users FROM purchase_stats)::numeric /
           (SELECT total_users FROM user_counts) * 100, 1)
    END
  )
  INTO v_result
  FROM user_counts, creator_counts, purchase_stats, sub_stats, fee_stats, fund_stats, link_stats, uniques;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_creator_promo_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
STABLE
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  WITH graded AS (
    SELECT
      count(*) FILTER (WHERE result = 'WIN')::int AS wins,
      count(*) FILTER (WHERE result = 'LOSS')::int AS losses,
      count(*) FILTER (WHERE result = 'PUSH')::int AS pushes,
      count(*) FILTER (WHERE result IN ('WIN','LOSS','PUSH'))::int AS graded_count
    FROM picks WHERE user_id = v_user_id
  )
  SELECT jsonb_build_object(
    'wins', g.wins,
    'losses', g.losses,
    'pushes', g.pushes,
    'graded_count', g.graded_count,
    'win_pct', CASE WHEN g.wins + g.losses > 0
                    THEN round(g.wins::numeric / (g.wins + g.losses) * 100, 1)
                    ELSE 0 END,
    'username', (SELECT username FROM profiles WHERE user_id = v_user_id),
    'display_name', (SELECT display_name FROM creator_profiles WHERE user_id = v_user_id)
  )
  INTO v_result
  FROM graded g;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_platform_promo_content()
RETURNS SETOF promo_content
LANGUAGE sql
SECURITY DEFINER SET search_path = public
STABLE
AS $$
  SELECT * FROM promo_content WHERE is_active = true ORDER BY updated_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_promo_content(
  p_key text,
  p_title text,
  p_body text,
  p_image_url text,
  p_cta_label text,
  p_cta_path text,
  p_is_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF p_key IS NULL OR length(trim(p_key)) < 2 THEN
    RAISE EXCEPTION 'KEY_REQUIRED';
  END IF;
  IF p_title IS NULL OR length(trim(p_title)) < 2 THEN
    RAISE EXCEPTION 'TITLE_REQUIRED';
  END IF;

  INSERT INTO promo_content (key, title, body, image_url, cta_label, cta_path, is_active, updated_by)
  VALUES (lower(trim(p_key)), trim(p_title), COALESCE(p_body,''), COALESCE(p_image_url,''),
          COALESCE(p_cta_label,''), COALESCE(p_cta_path,''), COALESCE(p_is_active, true), auth.uid())
  ON CONFLICT (key) DO UPDATE
  SET title = EXCLUDED.title,
      body = EXCLUDED.body,
      image_url = EXCLUDED.image_url,
      cta_label = EXCLUDED.cta_label,
      cta_path = EXCLUDED.cta_path,
      is_active = EXCLUDED.is_active,
      updated_at = now(),
      updated_by = auth.uid();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_growth_metrics() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_growth_metrics() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_creator_promo_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_creator_promo_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_platform_promo_content() TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_set_promo_content(text, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_promo_content(text, text, text, text, text, text, boolean) TO authenticated;