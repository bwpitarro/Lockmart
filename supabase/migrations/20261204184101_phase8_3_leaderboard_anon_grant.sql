/*
# Phase 8.3 — Grant get_leaderboard to anon

1. Purpose
The public homepage shows a top-3 leaderboard preview to signed-out visitors.
`get_leaderboard` was granted to `authenticated` only in phase8_1, so the
homepage still had to fetch the whole picks table. The function is SECURITY
INVOKER, so anon callers can only ever aggregate rows anon can already read
via the picks SELECT policy — no new data is exposed.

2. Security
- GRANT EXECUTE ON FUNCTION get_leaderboard(text,int,int) TO anon.
- No other changes.
*/

GRANT EXECUTE ON FUNCTION get_leaderboard(text, int, int) TO anon;
