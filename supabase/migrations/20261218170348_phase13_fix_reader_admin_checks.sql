/*
# Phase 13 — Add admin verification to alert-list and report-history readers

1. Purpose
   Regression testing (Phase 13 §10) found that `get_admin_ops_alerts` and
   `get_admin_report_snapshots` are SECURITY DEFINER functions granted to every
   authenticated user without their own admin check — the EXECUTE grant alone
   does not verify the caller is an admin. Both are converted to verify
   profiles.is_admin for the calling user before returning any rows.

2. Modified functions
   - get_admin_ops_alerts(text, int): now plpgsql with the admin check.
   - get_admin_report_snapshots(text, int): now plpgsql with the admin check.

3. Security changes
   - Grants unchanged (authenticated only). Behavior for real admins is
     identical; non-admin callers now receive NOT_AUTHORIZED.

4. Important notes
   - Read-only functions; no data is modified.
*/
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
  RETURN QUERY
  SELECT a.id, a.alert_type, a.severity, a.affected_system, a.title, a.summary,
         a.detail, a.recommended_action, a.status, a.created_at
  FROM admin_ops_alerts a
  WHERE (p_status = 'all' OR a.status = p_status)
  ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
           a.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 200);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_report_snapshots(p_type text, p_limit int DEFAULT 30)
RETURNS TABLE (
  period_start date,
  payload jsonb,
  created_at timestamptz
)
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
  RETURN QUERY
  SELECT s.period_start, s.payload, s.created_at
  FROM admin_report_snapshots s
  WHERE s.report_type = p_type
  ORDER BY s.period_start DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 90);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_ops_alerts(text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_ops_alerts(text, int) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_admin_report_snapshots(text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_report_snapshots(text, int) TO authenticated;
