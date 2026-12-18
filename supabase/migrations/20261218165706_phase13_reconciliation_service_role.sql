/*
# Allow the scheduled ops job to read the reconciliation snapshot

1. Modified functions
- `get_admin_reconciliation()` — the admin authorization check now also permits the
  service_role (the platform's own scheduled job), which previously could not satisfy the
  admin-only check and would have triggered a false "reconciliation failed" alert daily.
  Admin web access is unchanged: admins are still verified via profiles.is_admin.

2. Security changes
- No grant changes: service_role already holds EXECUTE on this function.
- No policy changes; the function reads aggregates only and mutates nothing.

3. Important notes
- This does not expose any new data to the browser. The service role is server-side only
  and never reaches the client. Financial data remains untouched (read-only aggregates).
*/
CREATE OR REPLACE FUNCTION public.get_admin_reconciliation()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_is_admin boolean; v jsonb;
BEGIN
IF auth.role() <> 'service_role' THEN
  SELECT COALESCE(bool_or(p.is_admin), false) INTO v_is_admin FROM profiles p WHERE p.user_id = auth.uid();
  IF NOT v_is_admin THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
END IF;

SELECT jsonb_build_object(
'checked_at', now(),
'bundles', jsonb_build_object(
'paid_total', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid'),
'pending_total', (SELECT count(*) FROM payments WHERE kind='credits' AND status='pending'),
'paid_amount', (SELECT COALESCE(sum(amount),0) FROM payments WHERE kind='credits' AND status='paid'),
'paid_10s', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND bundle_size=10),
'paid_25s', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND bundle_size=25),
'paid_missing_intent', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id=''))
),
'subscriptions', jsonb_build_object(
'active_subs', (SELECT count(*) FROM creator_subscriptions WHERE status='active'),
'invoices_recorded', (SELECT count(*) FROM transactions WHERE transaction_id ILIKE 'in_%'),
'paid_invoice_rows', (SELECT count(*) FROM payments WHERE kind='subscription' AND status='paid')
),
'unlock_earnings', jsonb_build_object(
'ledger_rows', (SELECT count(*) FROM creator_earnings),
'ledger_total', (SELECT COALESCE(sum(earnings),0) FROM creator_earnings),
'unlock_rows', (SELECT count(*) FROM unlocked_picks),
'flat_rate_ok', (SELECT NOT EXISTS (SELECT 1 FROM creator_earnings WHERE earnings <> 0.50))
),
'payouts', jsonb_build_object(
'pending', (SELECT count(*) FROM payout_requests WHERE status='pending'),
'approved_processing', (SELECT count(*) FROM payout_requests WHERE status IN ('approved','processing')),
'paid_total', (SELECT count(*) FROM payout_requests WHERE status='paid'),
'paid_amount', (SELECT COALESCE(sum(amount),0) FROM payout_requests WHERE status='paid'),
'rejected_failed', (SELECT count(*) FROM payout_requests WHERE status IN ('rejected','failed'))
),
'creator_fund', jsonb_build_object(
'balance', (SELECT COALESCE(total_balance,0) FROM creator_fund LIMIT 1),
'monthly_addition', (SELECT COALESCE(monthly_addition,0) FROM creator_fund LIMIT 1)
),
'refunds_disputes', jsonb_build_object(
'failed_transactions', (SELECT count(*) FROM transactions WHERE status IN ('failed','canceled')),
'refund_review_cases', (SELECT count(*) FROM credit_refund_reviews),
'refunds_needing_review', (SELECT count(*) FROM credit_refund_reviews WHERE review_status NOT IN ('auto_approved','resolved'))
),
'flags', jsonb_build_object(
'paid_credits_without_intent', (SELECT count(*) FROM payments WHERE kind='credits' AND status='paid' AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id='')),
'unlock_ledger_mismatch', (SELECT count(*) FROM creator_earnings WHERE earnings <> 0.50),
'paid_subs_without_invoice', (SELECT count(*) FROM payments WHERE kind='subscription' AND status='paid' AND (stripe_invoice_id IS NULL OR stripe_invoice_id=''))
)
) INTO v;
RETURN v;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_reconciliation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_reconciliation() TO authenticated, service_role;
