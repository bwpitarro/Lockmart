-- Update the default next_refresh to compute the next Wednesday at 5:00 AM CST (UTC-6)
-- CST is UTC-6, so 5:00 AM CST = 11:00 AM UTC
-- This function computes the next Wednesday 5:00 AM CST from a given timestamp (defaults to now())

CREATE OR REPLACE FUNCTION next_wednesday_refresh(from_ts timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ((from_ts AT TIME ZONE 'America/Chicago')::date + (
    CASE
      WHEN EXTRACT(dow FROM (from_ts AT TIME ZONE 'America/Chicago')::date)::int = 3
           AND (from_ts AT TIME ZONE 'America/Chicago')::time < '05:00'::time
        THEN 0
      ELSE ((3 - EXTRACT(dow FROM (from_ts AT TIME ZONE 'America/Chicago')::date)::int + 7) % 7)
    END
  )::int) + interval '5 hours'
$$;

-- Update the column default on user_memberships
ALTER TABLE user_memberships
  ALTER COLUMN next_refresh SET DEFAULT next_wednesday_refresh();
