/*
# Phase 7 (4/4): Hardening of pre-existing share_analytics and platform_settings

1. share_analytics
- Anonymous (browser, no account) could previously INSERT/UPDATE/DELETE/TRUNCATE share events — an abuse vector (fake share spam, tampering).
- All anonymous privileges revoked. Authenticated keeps INSERT (real share events from the app) and SELECT of own rows only. UPDATE/DELETE/TRUNCATE revoked.
- SELECT policy narrowed to own rows (was effectively "any authenticated user can read all share events").
2. platform_settings
- Anonymous had full DML including TRUNCATE; authenticated had TRUNCATE. All revoked.
- Settings stay readable by authenticated (existing app behavior), writes go through existing admin settings flow (service role / admin RPC paths).
3. No data changes; privileges only. Idempotent re-run safe.
*/

REVOKE ALL ON share_analytics FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON share_analytics FROM authenticated;

DROP POLICY IF EXISTS "share_read_own" ON share_analytics;
DROP POLICY IF EXISTS "share_read_any" ON share_analytics;
CREATE POLICY "share_read_own" ON share_analytics FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

REVOKE ALL ON platform_settings FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON platform_settings FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON platform_settings FROM authenticated;