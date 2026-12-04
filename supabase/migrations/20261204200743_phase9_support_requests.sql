/*
# Admin support queue fetch function (Phase 9, rev 3)

1. Modified Tables
- None.

2. New Functions
- `get_admin_support_requests()` — SECURITY DEFINER, returns up to 200 support requests (newest first).
  Internally verifies the caller is an admin via auth.uid(); raises NOT_AUTHORIZED otherwise.
  Needed because the regular SELECT policy on support_requests is owner-only, so the admin dashboard
  cannot read other users' tickets through the Data API. Centralizes that access behind an admin check
  instead of adding a second table-wide policy.

3. Security
- EXECUTE revoked from PUBLIC and anon; granted to authenticated (the function checks admin itself).
- All column references fully qualified to avoid RETURNS-TABLE name shadowing.
*/

CREATE OR REPLACE FUNCTION get_admin_support_requests()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  username text,
  email text,
  category text,
  subject text,
  message text,
  status text,
  admin_response text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  RETURN QUERY
  SELECT sr.id, sr.user_id, sr.username, sr.email, sr.category, sr.subject, sr.message,
         sr.status, sr.admin_response, sr.created_at, sr.updated_at
  FROM support_requests sr
  ORDER BY sr.created_at DESC
  LIMIT 200;
END;
$$;

REVOKE EXECUTE ON FUNCTION get_admin_support_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_admin_support_requests() TO authenticated;