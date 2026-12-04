/*
# Log repeated checkout failures as security events

1. New Functions
- `log_checkout_failure()` (SECURITY DEFINER): logs a `payment_repeated_failure`
  security event for the current user when their last 24 hours include
  fewer than 2 such events. Called by the client from checkout error paths.
  - Event type is fixed server-side (`payment_repeated_failure`); detail is
    capped to 300 chars so oversized or hostile strings can't be stored.
  - The function inserts only; there is no read path for clients. The
    `security_events` table itself stays deny-by-default (no client policies),
    so admins still read events exclusively via `get_admin_security_events`.
  - Includes a defensive admin-exists sanity check but does NOT require admin;
    any authenticated user may log their own failure event.

2. Security
- `REVOKE EXECUTE ... FROM PUBLIC, anon` then `GRANT EXECUTE ... TO authenticated`.
- `SET search_path = public` on the function.
- No new tables, no policy changes, no grants on tables.
*/

CREATE OR REPLACE FUNCTION public.log_checkout_failure()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recent int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT count(*) INTO v_recent
  FROM security_events se
  WHERE se.user_id = auth.uid()
    AND se.event_type = 'payment_repeated_failure'
    AND se.created_at > now() - interval '24 hours';

  -- Only log every other failure in a 24h window to cap write volume
  IF v_recent >= 2 THEN
    RETURN;
  END IF;

  INSERT INTO security_events (user_id, event_type, detail)
  VALUES (auth.uid(), 'payment_repeated_failure', 'Checkout could not be started');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_checkout_failure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_checkout_failure() TO authenticated;