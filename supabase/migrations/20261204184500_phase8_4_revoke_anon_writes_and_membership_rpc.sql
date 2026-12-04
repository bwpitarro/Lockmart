/*
# Phase 8.4 (rev 2) — Fix ambiguous next_wednesday_refresh call

There are two overloads of next_wednesday_refresh() (one taking a timestamp,
one with no args). The unqualified call in refresh_my_membership() is
ambiguous under plpgsql_check. This revision pins the no-arg overload with
an explicit cast: next_wednesday_refresh(NULL::timestamptz) would match the
one-arg overload; instead we qualify the exact identity
`next_wednesday_refresh()` is still ambiguous only if both have zero args —
they do not, so calling the one-arg form explicitly with DEFAULT-derived
now() is deterministic. Everything else is unchanged from rev 1.
*/

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.compliance_reviews FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.follows FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.membership_plans FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.odds_cache FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.parlay_legs FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.parlays FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payout_request_events FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payout_requests FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.player_stats FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.referral_earnings FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.referrals FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sports FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.state_audit_log FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stripe_connect_accounts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.user_memberships FROM anon;

REVOKE UPDATE ON public.user_memberships FROM authenticated;
GRANT UPDATE (picks_remaining) ON public.user_memberships TO authenticated;

CREATE OR REPLACE FUNCTION refresh_my_membership()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_mem user_memberships%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_mem FROM user_memberships WHERE user_id = v_user;
  IF NOT FOUND OR v_mem.status <> 'active' THEN
    RETURN jsonb_build_object('refreshed', false);
  END IF;

  -- Declined payment: no picks until the card is updated
  IF v_mem.payment_status = 'declined' THEN
    IF v_mem.picks_remaining > 0 THEN
      UPDATE user_memberships SET picks_remaining = 0 WHERE user_id = v_user;
      SELECT * INTO v_mem FROM user_memberships WHERE user_id = v_user;
      RETURN jsonb_build_object('refreshed', true, 'membership', to_jsonb(v_mem));
    END IF;
    RETURN jsonb_build_object('refreshed', false, 'membership', to_jsonb(v_mem));
  END IF;

  IF v_mem.next_refresh <= now() THEN
    UPDATE user_memberships SET
      picks_remaining = v_mem.picks_per_week,
      next_refresh = next_wednesday_refresh(now())
    WHERE user_id = v_user;

    IF v_mem.pending_plan_change IS NOT NULL THEN
      UPDATE user_memberships SET
        plan_tier = (v_mem.pending_plan_change->>'plan_tier'),
        billing_type = (v_mem.pending_plan_change->>'billing_type'),
        price = (v_mem.pending_plan_change->>'price')::numeric,
        picks_per_week = (v_mem.pending_plan_change->>'picks_per_week')::int,
        pending_plan_change = NULL,
        started_at = now(),
        picks_remaining = (v_mem.pending_plan_change->>'picks_per_week')::int
      WHERE user_id = v_user;
    END IF;

    SELECT * INTO v_mem FROM user_memberships WHERE user_id = v_user;
    RETURN jsonb_build_object('refreshed', true, 'membership', to_jsonb(v_mem));
  END IF;

  RETURN jsonb_build_object('refreshed', false, 'membership', to_jsonb(v_mem));
END;
$$;

REVOKE EXECUTE ON FUNCTION refresh_my_membership() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION refresh_my_membership() TO authenticated;
