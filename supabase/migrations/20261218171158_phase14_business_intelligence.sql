/*
# Phase 14 — Business performance & marketplace economics reporting

1. Summary
   Adds six read-only, admin-only reporting functions that compute business
   metrics directly from the verified ledger tables (payments,
   pick_credit_purchases, subscription_period_fees, credit_allocations,
   unlocked_picks, creator_earnings, creator_subscriptions, creator_payouts,
   payout_requests, payment_reversals, creator_fund, profiles, page_views).
   No financial records are written or modified; no new financial system is
   created — these are aggregation readers over existing books.

2. New functions (all SECURITY DEFINER, admin-checked, read-only)
   - get_executive_dashboard(p_days) — marketplace activity, revenue
     (gross credit / gross subscription / actual Stripe fees / refunds /
     creator split / fund / LockMart retained), growth & retention for the
     window and the preceding equal window (comparison periods).
   - get_unit_economics(p_days) — ARPPU, revenue per active user, average
     customer spend, avg unlocks per customer, purchase frequency,
     subscription retention, paying subs per creator. Estimates are labeled
     'derived'; no invented costs.
   - get_credit_economics() — credits purchased / consumed / remaining,
     unused balances, purchase frequency, revenue vs creator obligations.
   - get_subscription_economics() — active/canceled, retention, MRR,
     creator vs LockMart share (80/20 of net, from subscription_period_fees),
     avg price, revenue by creator and by sport.
   - get_customer_cohorts() — monthly registration cohorts: size, buyers,
     subscribers, spend, last activity, still-active share.
   - get_marketplace_health() — creator/customer balance, concentration of
     unlocks across creators, earnings distribution, activation/retention.
   - export_admin_report(p_type, p_days) — returns row arrays for admin CSV
     export: revenue, creator_earnings, subscriptions, credits, refunds,
     acquisition, marketplace.

3. Security
   - Every function verifies the caller is an admin server-side
     (profiles.user_id = auth.uid() AND is_admin) and raises NOT_AUTHORIZED.
   - EXECUTE revoked from PUBLIC and anon; granted to authenticated only.
   - No client-writable tables, no RLS changes, no data writes anywhere.

4. Notes
   - Stripe processing fees exist per-invoice only for subscriptions
     (subscription_period_fees); credit-purchase fees are not recorded
     per-transaction by Stripe webhooks, so fee figures are labeled
     accordingly in the UI rather than estimated.
   - Pending/failed payments are excluded everywhere; refunds are reported
     separately and never silently netted into gross.
*/

-- ============================================================
-- 1. Executive dashboard
-- ============================================================
CREATE OR REPLACE FUNCTION get_executive_dashboard(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_admin boolean;
  v_cur timestamptz;
  v_prev timestamptz;
  v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  v_cur := now() - make_interval(days => GREATEST(p_days, 1));
  v_prev := now() - make_interval(days => GREATEST(p_days, 1) * 2);

  SELECT jsonb_build_object(
    'p_days', p_days,
    'generated_at', now(),
    -- ---- Marketplace activity (all-time + in-window) ----
    'activity', jsonb_build_object(
      'total_users', (SELECT count(*) FROM profiles),
      'active_users_30d', (SELECT count(DISTINCT u.user_id) FROM (
          SELECT user_id, created_at FROM page_views
          UNION ALL SELECT user_id, unlocked_at FROM unlocked_picks
          UNION ALL SELECT user_id, created_at FROM pick_credit_purchases
          UNION ALL SELECT user_id, submitted_at FROM picks
        ) u WHERE u.created_at >= now() - interval '30 days'),
      'active_creators', (SELECT count(*) FROM profiles WHERE is_creator_enabled = true),
      'new_creators_window', (SELECT count(*) FROM profiles WHERE is_creator_enabled = true AND created_at >= v_cur),
      'published_picks_window', (SELECT count(*) FROM picks WHERE submitted_at >= v_cur),
      'pick_unlocks_window', (SELECT count(*) FROM unlocked_picks WHERE unlocked_at >= v_cur),
      'active_creator_subscriptions', (SELECT count(*) FROM creator_subscriptions WHERE status = 'active'),
      'paying_customers', (SELECT count(DISTINCT user_id) FROM payments WHERE status = 'paid')
    ),
    -- ---- Revenue (window) ----
    'revenue', jsonb_build_object(
      'gross_credit_purchases', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status = 'completed' AND created_at >= v_cur),
      'gross_subscription_payments', (SELECT COALESCE(sum(gross),0) FROM subscription_period_fees WHERE created_at >= v_cur),
      'stripe_fees_recorded', (SELECT COALESCE(sum(stripe_fee),0) FROM subscription_period_fees WHERE created_at >= v_cur),
      'refunds_chargebacks', (SELECT COALESCE(sum(amount),0) FROM payment_reversals WHERE created_at >= v_cur),
      'creator_unlock_earnings', (SELECT COALESCE(sum(earnings),0) FROM creator_earnings WHERE created_at >= v_cur),
      'creator_subscription_earnings', (SELECT COALESCE(sum(creator_share),0) FROM subscription_period_fees WHERE created_at >= v_cur),
      'creator_fund_contributions', (SELECT COALESCE(sum(creator_fund_amount),0) FROM pick_credit_purchases WHERE status = 'completed' AND created_at >= v_cur),
      'creator_fund_balance', (SELECT COALESCE(total_balance,0) FROM creator_fund ORDER BY updated_at DESC LIMIT 1),
      -- LockMart retained = platform share of subscription net (credit revenue has no recorded per-transaction fee split)
      'lockmart_subscription_retained', (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees WHERE created_at >= v_cur),
      'creator_liability_open', (
        SELECT COALESCE(sum(amount),0) FROM transactions
        WHERE source IN ('creator_fund_unlock','creator_subscription','creator_fund_payout')
          AND status IN ('available','reserved')
      ),
      'pending_payouts', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status IN ('pending','approved','processing')),
      'paid_out_total', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status = 'paid')
    ),
    -- ---- Growth (window vs prior window) ----
    'growth', jsonb_build_object(
      'cur', jsonb_build_object(
        'new_registrations', (SELECT count(*) FROM profiles WHERE created_at >= v_cur),
        'first_time_purchasers', (SELECT count(*) FROM (
            SELECT user_id, min(created_at) AS first_at FROM pick_credit_purchases WHERE status='completed' GROUP BY user_id
          ) f WHERE f.first_at >= v_cur),
        'repeat_purchasers', (SELECT count(*) FROM (
            SELECT user_id, min(created_at) AS first_at, count(*) AS n FROM pick_credit_purchases WHERE status='completed' GROUP BY user_id
          ) f WHERE f.n > 1 AND EXISTS (SELECT 1 FROM pick_credit_purchases p2 WHERE p2.user_id = f.user_id AND p2.status='completed' AND p2.created_at >= v_cur)),
        'credit_revenue', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_cur),
        'subscription_net_revenue', (SELECT COALESCE(sum(net),0) FROM subscription_period_fees WHERE created_at >= v_cur),
        'referred_buyers', (SELECT count(*) FROM pick_credit_purchases p WHERE p.status='completed' AND p.created_at >= v_cur
          AND EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type='signup' AND e.referred_user_id = p.user_id)),
        'organic_buyers', (SELECT count(*) FROM pick_credit_purchases p WHERE p.status='completed' AND p.created_at >= v_cur
          AND NOT EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type='signup' AND e.referred_user_id = p.user_id))
      ),
      'prev', jsonb_build_object(
        'new_registrations', (SELECT count(*) FROM profiles WHERE created_at >= v_prev AND created_at < v_cur),
        'first_time_purchasers', (SELECT count(*) FROM (
            SELECT user_id, min(created_at) AS first_at FROM pick_credit_purchases WHERE status='completed' GROUP BY user_id
          ) f WHERE f.first_at >= v_prev AND f.first_at < v_cur),
        'repeat_purchasers', (SELECT count(*) FROM (
            SELECT user_id, min(created_at) AS first_at, count(*) AS n FROM pick_credit_purchases WHERE status='completed' GROUP BY user_id
          ) f WHERE f.n > 1 AND EXISTS (SELECT 1 FROM pick_credit_purchases p2 WHERE p2.user_id = f.user_id AND p2.status='completed' AND p2.created_at >= v_prev AND p2.created_at < v_cur)),
        'credit_revenue', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_prev AND created_at < v_cur),
        'subscription_net_revenue', (SELECT COALESCE(sum(net),0) FROM subscription_period_fees WHERE created_at >= v_prev AND created_at < v_cur),
        'referred_buyers', (SELECT count(*) FROM pick_credit_purchases p WHERE p.status='completed' AND p.created_at >= v_prev AND p.created_at < v_cur
          AND EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type='signup' AND e.referred_user_id = p.user_id)),
        'organic_buyers', (SELECT count(*) FROM pick_credit_purchases p WHERE p.status='completed' AND p.created_at >= v_prev AND p.created_at < v_cur
          AND NOT EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type='signup' AND e.referred_user_id = p.user_id))
      ),
      -- retention: of previous-window buyers, share who bought again in current window
      'customer_retention_pct', (
        SELECT round(100.0 * count(*) FILTER (WHERE again)/GREATEST(count(*),1), 1) FROM (
          SELECT EXISTS (
            SELECT 1 FROM pick_credit_purchases p2
            WHERE p2.user_id = p1.user_id AND p2.status='completed' AND p2.created_at >= v_cur
          ) AS again
          FROM (SELECT DISTINCT user_id FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_prev AND created_at < v_cur) p1
        ) r
      ),
      'creator_retention_pct', (
        SELECT round(100.0 * count(*) FILTER (WHERE again)/GREATEST(count(*),1), 1) FROM (
          SELECT EXISTS (
            SELECT 1 FROM creator_earnings e2
            WHERE e2.user_id = e1.user_id AND e2.created_at >= v_cur
          ) AS again
          FROM (SELECT DISTINCT user_id FROM creator_earnings WHERE created_at >= v_prev AND created_at < v_cur) e1
        ) r
      ),
      'purchaser_conversion_pct', (
        SELECT round(100.0 * (SELECT count(*) FROM profiles WHERE created_at >= v_prev AND created_at < v_cur AND is_creator_enabled = false AND EXISTS (
            SELECT 1 FROM pick_credit_purchases p WHERE p.user_id = profiles.user_id AND p.status='completed'
          )) / GREATEST((SELECT count(*) FROM profiles WHERE created_at >= v_prev AND created_at < v_cur AND is_creator_enabled = false), 1), 1)
      )
    ),
    'labels', jsonb_build_object(
      'stripe_fees_note', 'Actual Stripe fees are recorded per invoice for creator subscriptions only. Credit-purchase processing fees are not recorded per transaction and are intentionally not estimated.',
      'gross_vs_net', 'Gross = customer payments before processing fees. Creator earnings and LockMart retained revenue for subscriptions are shares of net (gross minus actual Stripe fees).'
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- 2. Unit economics
-- ============================================================
CREATE OR REPLACE FUNCTION get_unit_economics(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_admin boolean; v_cur timestamptz; v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  v_cur := now() - make_interval(days => GREATEST(p_days, 1));

  SELECT jsonb_build_object(
    'p_days', p_days,
    'window_start', v_cur,
    'avg_customer_spend', (
      SELECT round(COALESCE(sum(amount_paid),0) / GREATEST(count(DISTINCT user_id),1), 2)
      FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_cur
    ),
    'avg_revenue_per_paying_customer', (
      SELECT round((
        (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_cur) +
        (SELECT COALESCE(sum(gross),0) FROM subscription_period_fees WHERE created_at >= v_cur)
      ) / GREATEST((
        SELECT count(DISTINCT user_id) FROM (
          SELECT user_id FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_cur
          UNION SELECT subscriber_id FROM creator_subscriptions WHERE created_at >= v_cur
        ) payer
      ),1), 2)
    ),
    'avg_revenue_per_active_user', (
      SELECT round((
        (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_cur) +
        (SELECT COALESCE(sum(gross),0) FROM subscription_period_fees WHERE created_at >= v_cur)
      ) / GREATEST((SELECT count(DISTINCT user_id) FROM (
          SELECT user_id, created_at FROM page_views
          UNION ALL SELECT user_id, unlocked_at FROM unlocked_picks
          UNION ALL SELECT user_id, created_at FROM pick_credit_purchases
          UNION ALL SELECT user_id, submitted_at FROM picks
        ) u WHERE u.created_at >= v_cur),1), 2)
    ),
    'avg_creator_unlock_earnings', (
      SELECT round(COALESCE(sum(earnings),0) / GREATEST(count(DISTINCT user_id),1), 2)
      FROM creator_earnings WHERE created_at >= v_cur
    ),
    'avg_unlocks_per_customer', (
      SELECT round(1.0 * count(*) / GREATEST(count(DISTINCT user_id),1), 2)
      FROM unlocked_picks WHERE unlocked_at >= v_cur
    ),
    'avg_paying_subscribers_per_creator', (
      SELECT round(1.0 * count(*) / GREATEST(count(DISTINCT creator_id),1), 2)
      FROM creator_subscriptions WHERE status='active'
    ),
    'credit_purchase_frequency_per_buyer', (
      SELECT round(1.0 * count(*) / GREATEST(count(DISTINCT user_id),1), 2)
      FROM pick_credit_purchases WHERE status='completed' AND created_at >= v_cur
    ),
    'subscription_retention_pct', (
      SELECT round(100.0 * count(*) FILTER (WHERE status='active') / GREATEST(count(*),1), 1)
      FROM creator_subscriptions WHERE created_at >= v_cur
    ),
    'unlock_revenue', (
      SELECT COALESCE(sum(credits_used),0) * 1.0 FROM unlocked_picks WHERE unlocked_at >= v_cur
    ),
    'creator_obligation_unlocks', (
      SELECT COALESCE(sum(creator_payout),0) FROM unlocked_picks WHERE unlocked_at >= v_cur
    ),
    'labels', jsonb_build_object(
      'method', 'All figures are derived from actual transaction records in the selected window. No acquisition costs or platform operating expenses are recorded in the database, so customer acquisition cost and contribution margin are intentionally omitted rather than estimated.',
      'unlock_revenue_note', 'Unlock revenue is valued at 1 credit (the unlock price) per unlocked pick; the creator obligation is the flat $0.50 per successful unlock.'
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- 3. Credit purchase economics
-- ============================================================
CREATE OR REPLACE FUNCTION get_credit_economics()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'credits_purchased', (SELECT COALESCE(sum(credits_issued),0) FROM credit_allocations WHERE status <> 'removed'),
    'credits_consumed', (SELECT COALESCE(sum(credits_spent),0) FROM credit_allocations),
    'credits_removed', (SELECT COALESCE(sum(credits_removed),0) FROM credit_allocations),
    'credits_remaining', (SELECT COALESCE(sum(credits_remaining),0) FROM pick_credit_accounts),
    'customers_with_balance', (SELECT count(*) FROM pick_credit_accounts WHERE credits_remaining > 0),
    'avg_credits_per_customer', (
      SELECT round(COALESCE(sum(credits_spent),0)::numeric / GREATEST(count(DISTINCT user_id),1), 2) FROM credit_allocations
    ),
    'avg_unused_balance', (SELECT round(COALESCE(avg(credits_remaining),0), 2) FROM pick_credit_accounts WHERE credits_remaining > 0),
    'total_purchases', (SELECT count(*) FROM pick_credit_purchases WHERE status='completed'),
    'purchase_frequency_per_buyer', (
      SELECT round(1.0 * count(*) / GREATEST(count(DISTINCT user_id),1), 2)
      FROM pick_credit_purchases WHERE status='completed'
    ),
    'bundle_10_count', (SELECT count(*) FROM pick_credit_purchases WHERE status='completed' AND bundle_size=10),
    'bundle_25_count', (SELECT count(*) FROM pick_credit_purchases WHERE status='completed' AND bundle_size=25),
    'revenue_total', (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases WHERE status='completed'),
    'fund_contributions_total', (SELECT COALESCE(sum(creator_fund_amount),0) FROM pick_credit_purchases WHERE status='completed'),
    'creator_unlock_obligations_total', (SELECT COALESCE(sum(creator_payout),0) FROM unlocked_picks),
    'unlock_rows', (SELECT count(*) FROM unlocked_picks),
    'flat_rate_ok', (SELECT NOT EXISTS (SELECT 1 FROM creator_earnings WHERE earnings <> 0.50)),
    'health_note', 'Healthy means unlock consumption keeps pace with purchases and creator obligations reconcile exactly to $0.50 per unlock. Prices, bundle sizes, and fund rules are fixed and are not evaluated here.'
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- 4. Creator subscription economics (80/20 of net preserved)
-- ============================================================
CREATE OR REPLACE FUNCTION get_subscription_economics()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'active_subscriptions', (SELECT count(*) FROM creator_subscriptions WHERE status='active'),
    'canceled_subscriptions', (SELECT count(*) FROM creator_subscriptions WHERE status='canceled'),
    'retention_pct', (
      SELECT round(100.0 * count(*) FILTER (WHERE status='active') / GREATEST(count(*),1), 1) FROM creator_subscriptions
    ),
    'monthly_recurring_revenue', (
      SELECT COALESCE(sum(monthly_price),0) FROM creator_subscriptions WHERE status='active'
    ),
    'avg_subscription_price', (
      SELECT round(COALESCE(avg(monthly_price),0), 2) FROM creator_subscriptions WHERE status='active'
    ),
    'gross_subscription_payments', (SELECT COALESCE(sum(gross),0) FROM subscription_period_fees),
    'stripe_fees_actual', (SELECT COALESCE(sum(stripe_fee),0) FROM subscription_period_fees),
    'net_subscription_revenue', (SELECT COALESCE(sum(net),0) FROM subscription_period_fees),
    'creator_share_total', (SELECT COALESCE(sum(creator_share),0) FROM subscription_period_fees),
    'lockmart_share_total', (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees),
    'split_integrity_ok', (
      SELECT NOT EXISTS (
        SELECT 1 FROM subscription_period_fees
        WHERE abs(creator_share - 0.8 * net) > 0.005 OR abs(platform_share - 0.2 * net) > 0.005
      )
    ),
    'by_creator', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'username', pr.username,
        'active_subs', sc.active_subs,
        'mrr', sc.mrr,
        'creator_earnings', sc.creator_earnings
      ) ORDER BY sc.mrr DESC)
      FROM (
        SELECT cs.creator_id,
          count(*) FILTER (WHERE cs.status='active') AS active_subs,
          COALESCE(sum(cs.monthly_price) FILTER (WHERE cs.status='active'),0) AS mrr,
          (SELECT COALESCE(sum(f.creator_share),0) FROM subscription_period_fees f WHERE f.stripe_subscription_id = ANY(
            SELECT cs2.stripe_subscription_id FROM creator_subscriptions cs2 WHERE cs2.creator_id = cs.creator_id
          )) AS creator_earnings
        FROM creator_subscriptions cs
        GROUP BY cs.creator_id
      ) sc
      JOIN profiles pr ON pr.user_id = sc.creator_id
    ), '[]'::jsonb),
    'by_sport', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('sport', s.sport_key, 'active_subs', s.active_subs, 'mrr', s.mrr) ORDER BY s.mrr DESC)
      FROM (
        SELECT COALESCE((SELECT max(p.sport_key) FROM picks p WHERE p.user_id = cs.creator_id), 'unknown') AS sport_key,
          count(*) FILTER (WHERE cs.status='active') AS active_subs,
          COALESCE(sum(cs.monthly_price) FILTER (WHERE cs.status='active'),0) AS mrr
        FROM creator_subscriptions cs
        GROUP BY cs.creator_id
      ) s
    ), '[]'::jsonb),
    'note', 'The 80/20 split applies only to creator subscriptions (of net after actual Stripe fees). Individual pick unlocks pay a flat $0.50 to the creator and are reported under credit economics.'
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- 5. Customer cohorts (lifetime value & retention)
-- ============================================================
CREATE OR REPLACE FUNCTION get_customer_cohorts()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'cohorts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'cohort_month', to_char(c.cohort_month, 'YYYY-MM'),
        'registered', c.registered,
        'buyers', c.buyers,
        'subscribers', c.subscribers,
        'total_spend', c.total_spend,
        'avg_spend', round(c.total_spend / GREATEST(c.buyers,1), 2),
        'active_last_30d', c.active_last_30d,
        'retention_pct', round(100.0 * c.active_last_30d / GREATEST(c.registered,1), 1)
      ) ORDER BY c.cohort_month DESC)
      FROM (
        SELECT date_trunc('month', p.created_at) AS cohort_month,
          count(*) AS registered,
          count(DISTINCT pcp.user_id) AS buyers,
          count(DISTINCT cs.subscriber_id) AS subscribers,
          COALESCE(sum(pcp.spend),0) AS total_spend,
          count(DISTINCT CASE WHEN act.last_active >= now() - interval '30 days' THEN p.user_id END) AS active_last_30d
        FROM profiles p
        LEFT JOIN (
          SELECT user_id, sum(amount_paid) AS spend FROM pick_credit_purchases WHERE status='completed' GROUP BY user_id
        ) pcp ON pcp.user_id = p.user_id
        LEFT JOIN creator_subscriptions cs ON cs.subscriber_id = p.user_id
        LEFT JOIN (
          SELECT user_id, max(created_at) AS last_active FROM (
            SELECT user_id, created_at FROM page_views
            UNION ALL SELECT user_id, unlocked_at FROM unlocked_picks
            UNION ALL SELECT user_id, created_at FROM pick_credit_purchases
            UNION ALL SELECT user_id, submitted_at FROM picks
          ) a GROUP BY user_id
        ) act ON act.user_id = p.user_id
        GROUP BY date_trunc('month', p.created_at)
      ) c
    ), '[]'::jsonb),
    'first_purchase_distribution', jsonb_build_object(
      'with_first_credit_purchase', (SELECT count(*) FROM (SELECT user_id, min(created_at) f FROM pick_credit_purchases WHERE status='completed' GROUP BY user_id) x),
      'with_first_unlock', (SELECT count(*) FROM (SELECT user_id, min(unlocked_at) f FROM unlocked_picks GROUP BY user_id) x),
      'with_subscription_ever', (SELECT count(DISTINCT subscriber_id) FROM creator_subscriptions)
    ),
    'spend_over_time', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'revenue', rev, 'buyers', b) ORDER BY m)
      FROM (
        SELECT date_trunc('month', created_at) m, COALESCE(sum(amount_paid),0) rev, count(DISTINCT user_id) b
        FROM pick_credit_purchases WHERE status='completed' GROUP BY 1
      ) s
    ), '[]'::jsonb),
    'limitations', 'Customer history begins when the ledger tables were introduced; early cohorts may understate true lifetime value. Inactive simply means no recorded activity in the last 30 days.'
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- 6. Marketplace health
-- ============================================================
CREATE OR REPLACE FUNCTION get_marketplace_health()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

  WITH creator_stats AS (
    SELECT p.user_id, p.username, p.created_at AS creator_since,
      (SELECT count(*) FROM picks pk WHERE pk.user_id = p.user_id AND pk.result IN ('WIN','LOSS','PUSH')) AS graded_picks,
      (SELECT count(*) FROM unlocked_picks u JOIN picks pk ON pk.id = u.pick_id WHERE pk.user_id = p.user_id) AS unlocks,
      (SELECT COALESCE(sum(ce.earnings),0) FROM creator_earnings ce WHERE ce.user_id = p.user_id) AS unlock_earnings,
      (SELECT count(*) FROM creator_subscriptions cs WHERE cs.creator_id = p.user_id AND cs.status='active') AS active_subs
    FROM profiles p WHERE p.is_creator_enabled = true
  ),
  tot AS (SELECT count(*) AS n, COALESCE(sum(unlocks),0) AS total_unlocks FROM creator_stats)
  SELECT jsonb_build_object(
    'generated_at', now(),
    'active_creators', (SELECT n FROM tot),
    'paying_customers', (SELECT count(DISTINCT user_id) FROM payments WHERE status='paid'),
    'customers_per_creator', (
      SELECT round(1.0 * (SELECT count(DISTINCT user_id) FROM payments WHERE status='paid') / GREATEST((SELECT n FROM tot),1), 2)
    ),
    'creators_with_unlocks', (SELECT count(*) FROM creator_stats WHERE unlocks > 0),
    'creators_without_unlocks', (SELECT count(*) FROM creator_stats WHERE unlocks = 0),
    'creators_strong_unlocks', (SELECT count(*) FROM creator_stats WHERE unlocks >= 10),
    'creator_subscription_adoption_pct', (
      SELECT round(100.0 * count(*) FILTER (WHERE active_subs > 0) / GREATEST((SELECT n FROM tot),1), 1) FROM creator_stats
    ),
    'new_creators_last_30d', (SELECT count(*) FROM profiles WHERE is_creator_enabled AND created_at >= now() - interval '30 days'),
    'activated_new_creator_pct', (
      SELECT round(100.0 * count(*) FILTER (WHERE EXISTS (SELECT 1 FROM picks pk WHERE pk.user_id = p.user_id)) / GREATEST(count(*),1), 1)
      FROM profiles p WHERE p.is_creator_enabled AND p.created_at >= now() - interval '30 days'
    ),
    'creator_retention_pct', (
      SELECT round(100.0 * count(*) FILTER (WHERE EXISTS (SELECT 1 FROM picks pk WHERE pk.user_id = c.user_id AND pk.submitted_at >= now() - interval '30 days')) / GREATEST(count(*),1), 1)
      FROM profiles c WHERE c.is_creator_enabled AND c.created_at < now() - interval '30 days'
    ),
    'top_creator_unlock_share_pct', (
      SELECT round(100.0 * COALESCE(max(cs.unlocks),0) / GREATEST((SELECT total_unlocks FROM tot),1), 1)
      FROM (SELECT unlocks FROM creator_stats ORDER BY unlocks DESC LIMIT 1) cs
    ),
    'top3_creator_unlock_share_pct', (
      SELECT round(100.0 * COALESCE(sum(cs.unlocks),0) / GREATEST((SELECT total_unlocks FROM tot),1), 1)
      FROM (SELECT unlocks FROM creator_stats ORDER BY unlocks DESC LIMIT 3) cs
    ),
    'earnings_distribution', (
      SELECT jsonb_build_object(
        'zero', count(*) FILTER (WHERE unlock_earnings = 0),
        'under_5', count(*) FILTER (WHERE unlock_earnings > 0 AND unlock_earnings < 5),
        'five_to_25', count(*) FILTER (WHERE unlock_earnings >= 5 AND unlock_earnings < 25),
        'over_25', count(*) FILTER (WHERE unlock_earnings >= 25)
      ) FROM creator_stats
    ),
    'creators', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'username', username, 'graded_picks', graded_picks, 'unlocks', unlocks,
        'unlock_earnings', unlock_earnings, 'active_subs', active_subs
      ) ORDER BY unlocks DESC)
      FROM creator_stats
    ), '[]'::jsonb),
    'note', 'Unlock concentration shows how evenly customer demand spreads across creators. Statistics come only from graded activity and actual unlock records.'
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ============================================================
-- 7. Admin exports (row arrays for CSV)
-- ============================================================
CREATE OR REPLACE FUNCTION export_admin_report(p_type text, p_days integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_admin boolean; v_cur timestamptz := now() - make_interval(days => GREATEST(p_days,1)); v_result jsonb;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  IF p_type NOT IN ('revenue','creator_earnings','subscriptions','credits','refunds','acquisition','marketplace') THEN
    RAISE EXCEPTION 'INVALID_REPORT_TYPE';
  END IF;

  CASE p_type
    WHEN 'revenue' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.day), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT d::date AS day,
          (SELECT COALESCE(sum(amount_paid),0) FROM pick_credit_purchases p WHERE p.status='completed' AND p.created_at::date = d::date) AS credit_revenue,
          (SELECT COALESCE(sum(gross),0) FROM subscription_period_fees f WHERE f.created_at::date = d::date) AS subscription_gross,
          (SELECT COALESCE(sum(stripe_fee),0) FROM subscription_period_fees f WHERE f.created_at::date = d::date) AS stripe_fees,
          (SELECT COALESCE(sum(creator_share),0) FROM subscription_period_fees f WHERE f.created_at::date = d::date) AS creator_share,
          (SELECT COALESCE(sum(platform_share),0) FROM subscription_period_fees f WHERE f.created_at::date = d::date) AS lockmart_share,
          (SELECT COALESCE(sum(amount),0) FROM payment_reversals r WHERE r.created_at::date = d::date) AS refunds
        FROM generate_series(v_cur, now(), interval '1 day') d
      ) r WHERE r.credit_revenue <> 0 OR r.subscription_gross <> 0 OR r.refunds <> 0;
    WHEN 'creator_earnings' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.total DESC), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT pr.username, ce.user_id,
          count(*) AS unlock_rows,
          COALESCE(sum(ce.earnings),0) AS total,
          min(ce.created_at)::date AS first_earning,
          max(ce.created_at)::date AS last_earning
        FROM creator_earnings ce JOIN profiles pr ON pr.user_id = ce.user_id
        WHERE ce.created_at >= v_cur
        GROUP BY ce.user_id, pr.username
      ) r;
    WHEN 'subscriptions' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.created_at DESC), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT cs.id, pc.username AS creator, ps.username AS subscriber,
          cs.monthly_price, cs.status, cs.billing_cycle,
          cs.created_at::date AS started, cs.canceled_at::date AS canceled,
          COALESCE((SELECT sum(f.gross) FROM subscription_period_fees f WHERE f.stripe_subscription_id = cs.stripe_subscription_id),0) AS gross_paid,
          COALESCE((SELECT sum(f.stripe_fee) FROM subscription_period_fees f WHERE f.stripe_subscription_id = cs.stripe_subscription_id),0) AS fees,
          COALESCE((SELECT sum(f.creator_share) FROM subscription_period_fees f WHERE f.stripe_subscription_id = cs.stripe_subscription_id),0) AS creator_share
        FROM creator_subscriptions cs
        JOIN profiles pc ON pc.user_id = cs.creator_id
        JOIN profiles ps ON ps.user_id = cs.subscriber_id
        WHERE cs.created_at >= v_cur
      ) r;
    WHEN 'credits' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.created_at DESC), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT pcp.id, pr.username, pcp.bundle_size, pcp.amount_paid, pcp.creator_fund_amount,
          pcp.status, pcp.created_at::date AS purchased,
          ca.credits_issued, ca.credits_spent
        FROM pick_credit_purchases pcp
        JOIN profiles pr ON pr.user_id = pcp.user_id
        LEFT JOIN credit_allocations ca ON ca.purchase_id = pcp.id
        WHERE pcp.created_at >= v_cur
      ) r;
    WHEN 'refunds' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.created_at DESC), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT r.id, r.kind, r.amount, r.reason, r.status, r.created_at::date AS date,
          pr.username,
          cvr.review_status
        FROM payment_reversals r
        LEFT JOIN profiles pr ON pr.user_id = r.payment_id::text::uuid
        LEFT JOIN credit_refund_reviews cvr ON cvr.stripe_refund_id = r.stripe_refund_id
        WHERE r.created_at >= v_cur
      ) r;
    WHEN 'acquisition' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.cohort_month DESC), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT to_char(date_trunc('month', p.created_at), 'YYYY-MM') AS cohort_month,
          count(*) AS registered,
          count(*) FILTER (WHERE p.is_creator_enabled) AS new_creators,
          count(DISTINCT pcp.user_id) AS buyers,
          COALESCE(sum(pcp.amount_paid),0) AS credit_revenue,
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM creator_link_events e WHERE e.event_type='signup' AND e.referred_user_id = p.user_id)) AS referred_signups
        FROM profiles p
        LEFT JOIN pick_credit_purchases pcp ON pcp.user_id = p.user_id AND pcp.status='completed'
        WHERE p.created_at >= v_cur
        GROUP BY 1
      ) r;
    WHEN 'marketplace' THEN
      SELECT jsonb_build_object('rows', COALESCE(jsonb_agg(r ORDER BY r.unlocks DESC), '[]'::jsonb)) INTO v_result
      FROM (
        SELECT pr.username, pr.created_at::date AS creator_since,
          (SELECT count(*) FROM picks pk WHERE pk.user_id = pr.user_id) AS picks_published,
          (SELECT count(*) FROM picks pk WHERE pk.user_id = pr.user_id AND pk.result IN ('WIN','LOSS','PUSH')) AS graded,
          (SELECT count(*) FROM unlocked_picks u JOIN picks pk ON pk.id = u.pick_id WHERE pk.user_id = pr.user_id) AS unlocks,
          (SELECT COALESCE(sum(ce.earnings),0) FROM creator_earnings ce WHERE ce.user_id = pr.user_id) AS unlock_earnings,
          (SELECT count(*) FROM creator_subscriptions cs WHERE cs.creator_id = pr.user_id AND cs.status='active') AS active_subs
        FROM profiles pr WHERE pr.is_creator_enabled
      ) r;
  END CASE;

  RETURN v_result;
END;
$$;

-- ============================================================
-- Grants
-- ============================================================
REVOKE EXECUTE ON FUNCTION get_executive_dashboard(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_unit_economics(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_credit_economics() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_subscription_economics() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_customer_cohorts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_marketplace_health() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION export_admin_report(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_executive_dashboard(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION get_unit_economics(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION get_credit_economics() TO authenticated;
GRANT EXECUTE ON FUNCTION get_subscription_economics() TO authenticated;
GRANT EXECUTE ON FUNCTION get_customer_cohorts() TO authenticated;
GRANT EXECUTE ON FUNCTION get_marketplace_health() TO authenticated;
GRANT EXECUTE ON FUNCTION export_admin_report(text, integer) TO authenticated;
