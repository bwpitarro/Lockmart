/*
# Phase 3.1 — Scheduler configuration store

1. Purpose
   The database-level custom setting (ALTER DATABASE ... SET app.settings.*)
   is not permitted on this instance, so the cron job needs another place to
   read the grading endpoint URL. This migration adds a key/value config
   table in the private schema (service-role only).

2. New Tables
   - private.grading_config
     - key (text, primary key)
     - value (text)
     - updated_at (timestamptz)

3. Security
   - Private schema; all access revoked from PUBLIC/anon/authenticated.
   - The service role (used by cron and the Edge Function) can read it.

4. Notes
   - The cron job SQL is recreated to read the URL from this table instead of
     a database setting. The previous cron job is rescheduled in place.
*/

CREATE TABLE IF NOT EXISTS private.grading_config (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.grading_config FROM PUBLIC, anon, authenticated;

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
      'Authorization', 'Bearer ' || (SELECT secret FROM private.grading_secret WHERE id = 1),
      'x-grading-run-id', 'cron_' || floor(extract(epoch from now()))::text
    ),
    body := '{}'::jsonb
  );
  $$
);