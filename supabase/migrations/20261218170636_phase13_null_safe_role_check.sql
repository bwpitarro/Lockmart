/*
# Phase 13 — NULL-safe role comparison in the daily summary function

1. Purpose
   Regression testing caught a real defect introduced by the Phase 13
   service-role exception: `IF auth.role() <> 'service_role'` evaluates to NULL
   (not false) when auth.role() returns NULL, which happens in contexts without
   a JWT. A NULL condition is treated as false, so the admin verification was
   silently skipped for any caller in a JWT-less context — a non-admin could
   read the daily operational summary.

2. Modified functions
   - get_admin_daily_summary(): the guard is now
     `IF COALESCE(auth.role(), '') <> 'service_role'`, so NULL never bypasses
     the admin check. Real browser sessions (JWT present) behave as before.

3. Security changes
   - Grant list unchanged. Behavior: admin sessions pass; everyone else denied;
     the server-side scheduled job (service_role) still passes.

4. Important notes
   - The same NULL-compare hazard was audited in every other function that
     mentions service_role: get_admin_reconciliation and
     run_scheduled_ops_checks use `auth.role() <> 'service_role'` as their ONLY
     condition, but in those functions a NULL comparison makes the check FAIL
     CLOSED (raises NOT_AUTHORIZED), which is the safe direction. Only the
     daily summary inverted that logic; it is fixed here.
*/
CREATE OR REPLACE FUNCTION public.get_admin_daily_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    IF NOT EXISTS (
      SELECT 1 FROM profiles WHERE user_id = auth.uid() AND is_admin = true
    ) THEN
      RAISE EXCEPTION 'NOT_AUTHORIZED';
    END IF;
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
GRANT EXECUTE ON FUNCTION public.get_admin_daily_summary() TO authenticated, service_role;
