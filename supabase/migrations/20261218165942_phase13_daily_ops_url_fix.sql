/*
# Phase 13 — Point the daily ops cron job at the daily-ops function

1. Purpose
   Corrects the `lockmart-daily-ops` cron job target. The job must POST to the
   dedicated `daily-ops` edge function (alerts + digests), not the odds/grading
   endpoint. The URL is stored in private.grading_config under `daily_ops_url`,
   following the existing config-store pattern. No secrets are added.

2. Security
   - Same shared secret header model as grading; config table is service-role only.

3. Important notes
   - Advisory notifications only; no financial or account changes.
*/
INSERT INTO private.grading_config (key, value, updated_at)
VALUES (
  'daily_ops_url',
  'https://viimwyvnqydgzqjyvhpe.supabase.co/functions/v1/daily-ops',
  now()
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

SELECT cron.unschedule('lockmart-daily-ops')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lockmart-daily-ops');

SELECT cron.schedule(
  'lockmart-daily-ops',
  '0 6 * * *',
  $$
  SELECT net.http_post(
    url := (SELECT value FROM private.grading_config WHERE key = 'daily_ops_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-grading-secret', (SELECT secret FROM private.grading_secret WHERE id = 1)
    ),
    body := '{}'::jsonb
  );
  $$
) WHERE NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lockmart-daily-ops');
