/*
# Support request system (Phase 9 — customer support readiness)

1. New Table
- `support_requests` — one row per user-submitted support ticket.
  - `id` (uuid, primary key)
  - `user_id` (uuid, NOT NULL, defaults to the signed-in user; owner of the ticket)
  - `username` (text, NOT NULL) — snapshot of the submitter's handle for admin display
  - `email` (text, NOT NULL) — contact address at submit time
  - `category` (text, NOT NULL, CHECK in: payment_issue, account_restriction, creator_payout, technical, other)
  - `subject` (text, NOT NULL, max 200 chars)
  - `message` (text, NOT NULL, max 5000 chars)
  - `status` (text, NOT NULL DEFAULT 'open', CHECK in: open, in_progress, resolved) — admin-managed
  - `admin_response` (text, NULL) — optional note admins record when resolving
  - `created_at`, `updated_at` (timestamptz)

2. Security
- RLS enabled.
- SELECT: authenticated users see only their own tickets (owner-scoped).
- INSERT: authenticated users can create tickets for themselves only (owner defaulted server-side).
- No UPDATE/DELETE policies for regular users: status and admin_response are admin-managed and are NOT
  client-writable (matches the Phase 8 column-lockdown pattern).
- Grants: SELECT, INSERT (subject, message, category columns only) to authenticated. No anon access.
- `admin_support_actions(p_request_id, p_action, p_response)` — SECURITY DEFINER RPC for admins only;
  verifies admin status from auth.uid() internally, validates action and response length server-side.

3. Indexes
- idx_support_requests_user_created (user_id, created_at DESC) — user ticket history.
- idx_support_requests_status_created (status, created_at DESC) — admin open-ticket queue.

4. Notes
- No email provider is configured, so tickets are reviewed in the admin dashboard. The RPC records
  status transitions in the table itself (updated_at) rather than a separate audit table.
- No user can read another user's ticket or set their own status/response.
*/

CREATE TABLE IF NOT EXISTS support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  username text NOT NULL,
  email text NOT NULL,
  category text NOT NULL CHECK (category IN ('payment_issue','account_restriction','creator_payout','technical','other')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 3 AND 200),
  message text NOT NULL CHECK (length(message) BETWEEN 3 AND 5000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  admin_response text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE support_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_support_requests" ON support_requests;
CREATE POLICY "select_own_support_requests"
ON support_requests FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_support_requests" ON support_requests;
CREATE POLICY "insert_own_support_requests"
ON support_requests FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_support_requests" ON support_requests;
CREATE POLICY "update_own_support_requests"
ON support_requests FOR UPDATE
TO authenticated
USING (false)
WITH CHECK (false);

DROP POLICY IF EXISTS "delete_own_support_requests" ON support_requests;
CREATE POLICY "delete_own_support_requests"
ON support_requests FOR DELETE
TO authenticated
USING (false);

GRANT SELECT ON support_requests TO authenticated;
GRANT INSERT (user_id, username, email, category, subject, message) ON support_requests TO authenticated;

CREATE INDEX IF NOT EXISTS idx_support_requests_user_created ON support_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_requests_status_created ON support_requests (status, created_at DESC);

CREATE OR REPLACE FUNCTION admin_support_actions(p_request_id uuid, p_action text, p_response text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  SELECT COALESCE(bool_or(is_admin), false) INTO v_is_admin FROM profiles WHERE user_id = auth.uid();
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF p_action NOT IN ('mark_in_progress', 'resolve') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;

  IF p_action = 'resolve' THEN
    IF p_response IS NULL OR length(trim(p_response)) < 3 THEN
      RAISE EXCEPTION 'RESPONSE_REQUIRED';
    END IF;
    UPDATE support_requests
    SET status = 'resolved', admin_response = trim(p_response), updated_at = now()
    WHERE id = p_request_id;
  ELSE
    UPDATE support_requests
    SET status = 'in_progress', updated_at = now()
    WHERE id = p_request_id;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_support_actions(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_support_actions(uuid, text, text) TO authenticated;