/*
# Phase 13 — Schedule the daily operations check

1. Purpose
   Adds one pg_cron job (`lockmart-daily-ops`, 06:00 UTC daily) that POSTs to the
   `daily-ops` edge function with the same shared secret the grading scheduler
   uses. That function runs the deduped operational alert checks, delivers the
   admin daily summary in-app, and (Mondays) sends creator weekly summaries and
   milestone notifications, honoring each user's notification preferences.

2. Security
   - Reuses private.grading_config / private.grading_secret; no new secrets.
   - The function verifies the secret server-side; nothing client-callable changes.

3. Important notes
   - The job sends notifications and inserts advisory alert rows only. It never
     touches payments, balances, earnings, picks, or account state.
*/
SELECT cron.unschedule('lockmart-daily-ops')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lockmart-daily-ops');

SELECT cron.schedule(
  'lockmart-daily-ops',
  '0 6 * * *',
  $$
  SELECT net.http_post(
    url := (SELECT value FROM private.grading_config WHERE key = 'grading_url') || '' ,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-grading-secret', (SELECT secret FROM private.grading_secret WHERE id = 1)
    ),
    body := '{}'::jsonb
  );
  $$
) WHERE NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lockmart-daily-ops');
