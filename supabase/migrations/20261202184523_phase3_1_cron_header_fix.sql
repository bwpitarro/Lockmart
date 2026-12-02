/*
# Phase 3.1 — Scheduler cron header fix

1. Purpose
   The platform gateway requires the Authorization header on every Edge
   Function call to carry a valid JWT. The previous cron payload placed the
   shared grading secret in the Authorization header, which the gateway
   rejected before the function ran. This migration re-creates the cron job
   so that:

   - Authorization carries the project anon key (stored in
     private.grading_config under key 'anon_key'), satisfying the gateway.
   - The shared grading secret travels in the dedicated x-grading-secret
     header, which the Edge Function verifies against the database.
   - A unique x-grading-run-id is still generated per fire so overlapping
     runs cannot double-grade.

2. Security
   - No grants or policies change. The anon key stored in the private schema
     is the same public anon key the frontend already uses; storing it here
     simply lets the scheduler construct a valid platform-level call.

3. Notes
   - Fully additive; the job keeps the same name (lockmart-grading) and
     every-5-minutes cadence.
*/

SELECT cron.unschedule('lockmart-grading')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lockmart-grading');

SELECT cron.schedule(
  'lockmart-grading',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT value FROM private.grading_config WHERE key = 'grading_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT value FROM private.grading_config WHERE key = 'anon_key'),
      'x-grading-secret', (SELECT secret FROM private.grading_secret WHERE id = 1),
      'x-grading-run-id', 'cron_' || floor(extract(epoch from now()))::text
    ),
    body := '{}'::jsonb
  );
  $$
);