-- Prevent a user from submitting the same pick (same game, market, selection, and line) twice
CREATE UNIQUE INDEX IF NOT EXISTS unique_pick_per_user_per_game
ON picks (user_id, game_id, market, selection, COALESCE(line, ''))
WHERE game_id IS NOT NULL;