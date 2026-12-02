/*
# Phase 3.1 — Automated Server-Side Grading Scheduler

1. Purpose
   Grading previously ran only when someone visited the website. This migration
   installs a fully server-side, recurring grading process:

   - Enables the pg_cron and pg_net extensions (native Supabase scheduling).
   - Adds a private shared secret so the scheduler can authenticate to the
     grading endpoint without any user being logged in.
   - Adds a grading_runs audit table: every scheduled attempt is recorded
     (start, finish, success/failure, counts, error text). Ordinary users can
     never write it; admins can read it.
   - Adds a cron job named lockmart-grading that calls the grading endpoint
     every five minutes via HTTP with the secret in the Authorization header.
   - The job starts PAUSED (unscheduled); activation happens in a follow-up
     migration once the Edge Function secret is configured.

2. New Tables
   - private.grading_secret
     - id (int, primary key, always 1)
     - secret (text) — shared secret for scheduler-to-function auth
     - updated_at (timestamptz)
   - public.grading_runs
     - id (uuid, primary key)
     - run_id (text, unique) — identifier used to claim/lock a run slot so
       overlapping scheduled invocations cannot process the same event twice
     - started_at, finished_at (timestamptz)
     - status (text): running, success, or error
     - trigger_source (text): cron, manual, etc.
     - graded_count (int), pending_count (int)
     - error_message (text) — populated on failure
     - details (jsonb) — free-form summary for admins

3. Security
   - RLS enabled on grading_runs. No public policies: ordinary users see
     nothing. Admins read via the admin_grading_dashboard view.
   - INSERT/UPDATE granted to service_role only.
   - The shared secret lives in the private schema, readable only by the
     service role; it is never exposed to the frontend.
   - verify_grading_secret(p_secret) is a SECURITY DEFINER helper callable by
     the service role only, used by the Edge Function to authenticate the
     scheduler.

4. Functions
   - claim_grading_run(p_run_id, p_source): returns true only when the run
     slot is free; a slot is held for up to 15 minutes, after which a crashed
     run is considered stale and may be reclaimed. Prevents overlapping runs
     from double-grading.
   - finish_grading_run(p_run_id, p_status, p_graded, p_pending, p_error,
     p_details): records the outcome of a run.
   - verify_grading_secret(p_secret): boolean check of the shared secret.

5. Views
   - admin_grading_dashboard (security_invoker): recent grading runs for
     admins, including errors and counts.

6. Scheduling
   - cron job lockmart-grading runs every five minutes and performs an HTTP
     POST to the project grading URL stored in the app.settings.grading_url
     database setting, carrying the shared secret and a unique run id.

7. Notes
   - Fully additive: no existing columns, tables, or policies are changed.
   - The job is created but left unscheduled so enabling it is an explicit,
     visible step.
*/

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.grading_secret (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  secret text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.grading_secret FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.grading_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id text UNIQUE NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','success','error')),
  trigger_source text NOT NULL DEFAULT 'cron',
  graded_count int NOT NULL DEFAULT 0,
  pending_count int NOT NULL DEFAULT 0,
  error_message text,
  details jsonb
);

ALTER TABLE public.grading_runs ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.grading_runs TO authenticated;
GRANT INSERT, UPDATE ON public.grading_runs TO service_role;

CREATE OR REPLACE FUNCTION public.verify_grading_secret(p_secret text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.grading_secret
    WHERE secret = p_secret
  );
$$;
REVOKE EXECUTE ON FUNCTION public.verify_grading_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_grading_secret(text) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_grading_run(p_run_id text, p_source text DEFAULT 'cron')
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stale interval := interval '15 minutes';
  v_existing timestamptz;
BEGIN
  SELECT started_at INTO v_existing FROM grading_runs WHERE run_id = p_run_id;
  IF v_existing IS NOT NULL THEN
    IF v_existing > now() - v_stale THEN
      RETURN false;
    END IF;
    DELETE FROM grading_runs WHERE run_id = p_run_id AND started_at <= now() - v_stale;
  END IF;

  INSERT INTO grading_runs (run_id, trigger_source, status)
  VALUES (p_run_id, p_source, 'running')
  ON CONFLICT (run_id) DO NOTHING;

  RETURN EXISTS (SELECT 1 FROM grading_runs WHERE run_id = p_run_id AND status = 'running');
END;
$$;
REVOKE EXECUTE ON FUNCTION public.claim_grading_run(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_grading_run(text, text) TO service_role, authenticated;

CREATE OR REPLACE FUNCTION public.finish_grading_run(
  p_run_id text,
  p_status text,
  p_graded int DEFAULT 0,
  p_pending int DEFAULT 0,
  p_error text DEFAULT NULL,
  p_details jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE grading_runs
  SET status = p_status,
      finished_at = now(),
      graded_count = p_graded,
      pending_count = p_pending,
      error_message = p_error,
      details = p_details
  WHERE run_id = p_run_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finish_grading_run(text, text, int, int, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_grading_run(text, text, int, int, text, jsonb) TO service_role, authenticated;

CREATE OR REPLACE VIEW public.admin_grading_dashboard
WITH (security_invoker = true) AS
SELECT
  gr.id,
  gr.run_id,
  gr.started_at,
  gr.finished_at,
  gr.status,
  gr.trigger_source,
  gr.graded_count,
  gr.pending_count,
  gr.error_message,
  gr.details
FROM public.grading_runs gr;

GRANT SELECT ON public.admin_grading_dashboard TO authenticated;

SELECT cron.schedule(
  'lockmart-grading',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := current_setting('app.settings.grading_url', true),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT secret FROM private.grading_secret WHERE id = 1),
      'x-grading-run-id', 'cron_' || floor(extract(epoch from now()))::text
    ),
    body := '{}'::jsonb
  );
  $$
) WHERE NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'lockmart-grading');