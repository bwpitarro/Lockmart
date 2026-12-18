/*
# Lock page_views to insert-only for client roles

1. Summary
- `page_views` is insert-only telemetry. This migration pins the intended
  privilege state as a migration (it was set ad-hoc during testing):
  anon and authenticated may INSERT only; no SELECT/UPDATE/DELETE for any
  client role. Reads happen exclusively through the admin-only
  `get_admin_growth_report` SECURITY DEFINER function.

2. Security
- No policy changes. Grants only.
*/

REVOKE ALL ON public.page_views FROM anon, authenticated;
GRANT INSERT ON public.page_views TO anon, authenticated;
