/*
# Phase 4 Fix — Admin checks must compare auth.uid() to profiles.user_id

## 1. Plain-English explanation

Phase 4 payout approval was rejecting legitimate administrators. The admin
functions compared the caller's auth identity against `profiles.id`, but
`profiles.id` is an internal row key — the session identity is
`profiles.user_id` (which references auth.users). Every admin check therefore
failed with NOT_AUTHORIZED unless a profile's internal id happened to equal its
auth id.

## 2. Changes

In `admin_review_payout` and `admin_complete_payout`, the authorization query
changes from `WHERE id = v_admin` to `WHERE user_id = v_admin`.

## 3. Important notes

- Behavior for ordinary users is unchanged: they still fail the check.
- No data or schema changes beyond the two function replacements.
*/

CREATE OR REPLACE FUNCTION public.admin_review_payout(p_request_id uuid, p_action text, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_admin uuid := auth.uid();
v_request payout_requests%ROWTYPE;
BEGIN
IF v_admin IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;
IF NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = v_admin AND is_admin) THEN
RAISE EXCEPTION 'NOT_AUTHORIZED';
END IF;
IF p_action NOT IN ('approve','reject','processing') THEN
RAISE EXCEPTION 'INVALID_ACTION';
END IF;
IF p_action = 'reject' AND (p_reason IS NULL OR length(trim(p_reason)) < 3) THEN
RAISE EXCEPTION 'REASON_REQUIRED';
END IF;

SELECT * INTO v_request FROM payout_requests WHERE id = p_request_id FOR UPDATE;
IF v_request.id IS NULL THEN
RAISE EXCEPTION 'NOT_FOUND';
END IF;

IF p_action = 'approve' THEN
IF v_request.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
UPDATE payout_requests SET status = 'approved', reviewed_by = v_admin, reviewed_at = now()
WHERE id = p_request_id;
INSERT INTO payout_request_events (request_id, actor_id, action)
VALUES (p_request_id, v_admin, 'approved');

ELSIF p_action = 'processing' THEN
IF v_request.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
UPDATE payout_requests SET status = 'processing', reviewed_by = v_admin, reviewed_at = now()
WHERE id = p_request_id;
INSERT INTO payout_request_events (request_id, actor_id, action)
VALUES (p_request_id, v_admin, 'marked_processing');

ELSE -- reject
IF v_request.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
UPDATE payout_requests
SET status = 'rejected', rejection_reason = trim(p_reason),
reviewed_by = v_admin, reviewed_at = now()
WHERE id = p_request_id;
UPDATE transactions SET status = 'reversed'
WHERE transaction_id = 'wd_' || p_request_id::text AND source = 'withdrawal_request' AND status = 'reserved';
INSERT INTO payout_request_events (request_id, actor_id, action, reason)
VALUES (p_request_id, v_admin, 'rejected', trim(p_reason));
END IF;

RETURN jsonb_build_object('ok', true, 'status',
(SELECT status FROM payout_requests WHERE id = p_request_id));
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_complete_payout(p_request_id uuid, p_stripe_reference text DEFAULT NULL, p_success boolean DEFAULT true, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_admin uuid := auth.uid();
v_request payout_requests%ROWTYPE;
BEGIN
IF v_admin IS NULL THEN
RAISE EXCEPTION 'NOT_AUTHENTICATED';
END IF;
IF NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = v_admin AND is_admin) THEN
RAISE EXCEPTION 'NOT_AUTHORIZED';
END IF;

SELECT * INTO v_request FROM payout_requests WHERE id = p_request_id FOR UPDATE;
IF v_request.id IS NULL THEN
RAISE EXCEPTION 'NOT_FOUND';
END IF;

IF v_request.status IN ('paid','rejected','failed') THEN
RAISE EXCEPTION 'ALREADY_SETTLED';
END IF;

IF p_success THEN
-- A Stripe reference is required for a completed payout
IF p_stripe_reference IS NULL OR length(trim(p_stripe_reference)) < 3 THEN
RAISE EXCEPTION 'REFERENCE_REQUIRED';
END IF;
-- Reference must not already belong to another payout
IF EXISTS (
SELECT 1 FROM payout_requests
WHERE stripe_payout_reference = trim(p_stripe_reference) AND id <> p_request_id
) THEN
RAISE EXCEPTION 'DUPLICATE_REFERENCE';
END IF;

UPDATE payout_requests
SET status = 'paid',
stripe_payout_reference = trim(p_stripe_reference),
completed_at = now(),
completed_by = v_admin
WHERE id = p_request_id;

UPDATE transactions
SET status = 'paid'
WHERE transaction_id = 'wd_' || p_request_id::text
AND source = 'withdrawal_request' AND status = 'reserved';

INSERT INTO payout_request_events (request_id, actor_id, action, reason)
VALUES (p_request_id, v_admin, 'paid', p_note);

ELSE
UPDATE payout_requests
SET status = 'failed',
rejection_reason = COALESCE(trim(p_note), 'payout_failed'),
completed_at = now(),
completed_by = v_admin
WHERE id = p_request_id;

UPDATE transactions
SET status = 'reversed'
WHERE transaction_id = 'wd_' || p_request_id::text
AND source = 'withdrawal_request' AND status = 'reserved';

INSERT INTO payout_request_events (request_id, actor_id, action, reason)
VALUES (p_request_id, v_admin, 'failed', p_note);
END IF;

RETURN jsonb_build_object('ok', true, 'status',
(SELECT status FROM payout_requests WHERE id = p_request_id));
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_review_payout(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_payout(uuid,text,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_complete_payout(uuid,text,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_payout(uuid,text,boolean,text) TO authenticated;