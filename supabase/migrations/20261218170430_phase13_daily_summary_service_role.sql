/*
# Phase 13 — Allow the scheduled job to record the daily summary snapshot

1. Purpose
   The scheduled daily job (service_role) records the daily activity snapshot by
   calling get_admin_daily_summary(), which previously required an admin browser
   session (auth.uid() based). The scheduled job has no session, so snapshot
   recording failed with NOT_AUTHORIZED. The function now also permits the
   service_role, matching the existing reconciliation pattern.

2. Modified functions
   - get_admin_daily_summary(): admin check skipped for service_role callers.
     Browser behavior is unchanged: admins verified via profiles.is_admin.

3. Security changes
   - No grant changes; service_role already holds EXECUTE.
   - service_role is server-side only and never reachable from the browser.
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
  IF auth.role() <> 'service_role' THEN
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
