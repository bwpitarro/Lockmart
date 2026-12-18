/*
# Revoke anon table grants on admin marketing tables

1. Summary
- `creator_recruits` and `marketing_campaigns` are admin-only tables. Their
  RLS policies are already admin-only (verified), but broad table privileges
  had been granted to `anon` as well. This tightens to least privilege: all
  client roles lose table grants on both tables.

2. Security
- No policy changes. Admin access continues through the four authenticated
  admin policies per table. Anon and authenticated non-admins were already
  blocked by RLS; this also removes the unused grants.
- `page_views` keeps its insert-only grant (INSERT for anon + authenticated,
  no read path for clients by design).
*/

REVOKE ALL ON public.creator_recruits FROM anon;
REVOKE ALL ON public.marketing_campaigns FROM anon;
