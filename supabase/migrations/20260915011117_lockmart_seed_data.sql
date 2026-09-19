/*
# LockMart Seed Data

## Overview
Populates the database with realistic sample data for the prototype.

## Data Inserted
1. **sports** — NFL, NCAA, NBA, MLB, NHL
2. **membership_plans** — 6 plans (Starter/Pro/Elite × Monthly/Annual)
3. **creator_fund** — Initial fund balance
4. **state_eligibility** — All 50 US states (all ON by default, Arizona OFF as example)
5. **games** — Sample NFL, NCAA, NBA games with odds
6. **picks** — Sample picks from various handicappers with results
7. **state_audit_log** — Sample audit entry for Arizona
*/

-- ============ SPORTS ============
INSERT INTO sports (key, name, icon, display_order) VALUES
('nfl', 'NFL', 'football', 1),
('ncaa', 'NCAA', 'football', 2),
('nba', 'NBA', 'basketball', 3),
('mlb', 'MLB', 'baseball', 4),
('nhl', 'NHL', 'hockey', 5)
ON CONFLICT (key) DO NOTHING;

-- ============ MEMBERSHIP PLANS ============
INSERT INTO membership_plans (tier, name, billing, price, picks_per_week, description) VALUES
('starter', 'Starter', 'monthly', 14.99, 3, '3 picks per week'),
('pro', 'Pro', 'monthly', 29.99, 8, '8 picks per week'),
('elite', 'Elite', 'monthly', 49.99, 20, '20 picks per week'),
('starter', 'Starter Annual', 'annual', 149.99, 3, '3 picks per week — billed annually'),
('pro', 'Pro Annual', 'annual', 299.99, 8, '8 picks per week — billed annually'),
('elite', 'Elite Annual', 'annual', 499.99, 20, '20 picks per week — billed annually')
ON CONFLICT DO NOTHING;

-- ============ CREATOR FUND ============
INSERT INTO creator_fund (total_balance, monthly_addition, updated_at) VALUES
(127450, 2340, now())
ON CONFLICT DO NOTHING;

-- ============ STATE ELIGIBILITY (ALL 50 STATES) ============
INSERT INTO state_eligibility (state_name, state_code, platform, new_users, subscriptions, picks, creator_payouts, game_lines, submitted_picks, creator_fund_accrual, withdrawals)
SELECT state_name, state_code,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END,
  CASE WHEN state_name = 'Arizona' THEN false ELSE true END
FROM (VALUES
('Alabama','AL'),('Alaska','AK'),('Arizona','AZ'),('Arkansas','AR'),('California','CA'),
('Colorado','CO'),('Connecticut','CT'),('Delaware','DE'),('Florida','FL'),('Georgia','GA'),
('Hawaii','HI'),('Idaho','ID'),('Illinois','IL'),('Indiana','IN'),('Iowa','IA'),
('Kansas','KS'),('Kentucky','KY'),('Louisiana','LA'),('Maine','ME'),('Maryland','MD'),
('Massachusetts','MA'),('Michigan','MI'),('Minnesota','MN'),('Mississippi','MS'),('Missouri','MO'),
('Montana','MT'),('Nebraska','NE'),('Nevada','NV'),('New Hampshire','NH'),('New Jersey','NJ'),
('New Mexico','NM'),('New York','NY'),('North Carolina','NC'),('North Dakota','ND'),('Ohio','OH'),
('Oklahoma','OK'),('Oregon','OR'),('Pennsylvania','PA'),('Rhode Island','RI'),('South Carolina','SC'),
('South Dakota','SD'),('Tennessee','TN'),('Texas','TX'),('Utah','UT'),('Vermont','VT'),
('Virginia','VA'),('Washington','WA'),('West Virginia','WV'),('Wisconsin','WI'),('Wyoming','WY')
) AS t(state_name, state_code)
ON CONFLICT (state_name) DO NOTHING;

-- ============ STATE AUDIT LOG (SAMPLE) ============
INSERT INTO state_audit_log (state_name, field_changed, previous_status, new_status, admin_user, reason)
VALUES
('Arizona', 'platform', 'ON', 'OFF', 'admin@lockmart.com', 'Regulatory review — pending state compliance certification'),
('Arizona', 'new_users', 'ON', 'OFF', 'admin@lockmart.com', 'Regulatory review — pending state compliance certification'),
('Arizona', 'subscriptions', 'ON', 'OFF', 'admin@lockmart.com', 'Regulatory review — pending state compliance certification')
ON CONFLICT DO NOTHING;

-- ============ GAMES ============
INSERT INTO games (event_id, sport_key, sport_name, away_team, home_team, game_date, game_time, commence_time, status, spread_away, spread_home, moneyline_away, moneyline_home, total_over, total_under, season, week)
VALUES
('nfl_saints_cowboys_w4', 'nfl', 'NFL', 'Saints', 'Cowboys', '2026-09-21', '12:00 PM', '2026-09-21 17:00:00+00', 'upcoming',
  '{"point":"-3.5","price":"-110"}'::jsonb, '{"point":"+3.5","price":"-110"}'::jsonb,
  '{"price":"+155"}'::jsonb, '{"price":"-175"}'::jsonb,
  '{"point":"47.5","price":"-110"}'::jsonb, '{"point":"47.5","price":"-110"}'::jsonb,
  2026, 4),
('nfl_eagles_giants_w4', 'nfl', 'NFL', 'Eagles', 'Giants', '2026-09-21', '4:05 PM', '2026-09-21 20:05:00+00', 'upcoming',
  '{"point":"-7.0","price":"-110"}'::jsonb, '{"point":"+7.0","price":"+110"}'::jsonb,
  '{"price":"-290"}'::jsonb, '{"price":"+240"}'::jsonb,
  '{"point":"44.5","price":"-110"}'::jsonb, '{"point":"44.5","price":"-110"}'::jsonb,
  2026, 4),
('nfl_chiefs_bills_w4', 'nfl', 'NFL', 'Chiefs', 'Bills', '2026-09-21', '8:20 PM', '2026-09-22 00:20:00+00', 'upcoming',
  '{"point":"+2.5","price":"-110"}'::jsonb, '{"point":"-2.5","price":"-110"}'::jsonb,
  '{"price":"+125"}'::jsonb, '{"price":"-145"}'::jsonb,
  '{"point":"51.5","price":"-110"}'::jsonb, '{"point":"51.5","price":"-110"}'::jsonb,
  2026, 4),
('ncaa_lsu_alabama_w4', 'ncaa', 'NCAA', 'LSU', 'Alabama', '2026-09-20', '7:00 PM', '2026-09-20 23:00:00+00', 'upcoming',
  '{"point":"+4.5","price":"-110"}'::jsonb, '{"point":"-4.5","price":"-110"}'::jsonb,
  '{"price":"+170"}'::jsonb, '{"price":"-200"}'::jsonb,
  '{"point":"56.5","price":"-110"}'::jsonb, '{"point":"56.5","price":"-110"}'::jsonb,
  2026, 4),
('ncaa_ohiost_michigan_w4', 'ncaa', 'NCAA', 'Ohio State', 'Michigan', '2026-09-20', '12:00 PM', '2026-09-20 16:00:00+00', 'upcoming',
  '{"point":"-3.0","price":"-110"}'::jsonb, '{"point":"+3.0","price":"+110"}'::jsonb,
  '{"price":"-160"}'::jsonb, '{"price":"+140"}'::jsonb,
  '{"point":"48.5","price":"-110"}'::jsonb, '{"point":"48.5","price":"-110"}'::jsonb,
  2026, 4),
('nba_lakers_celtics_w1', 'nba', 'NBA', 'Lakers', 'Celtics', '2026-09-19', '7:30 PM', '2026-09-19 23:30:00+00', 'upcoming',
  '{"point":"+5.5","price":"-110"}'::jsonb, '{"point":"-5.5","price":"-110"}'::jsonb,
  '{"price":"+185"}'::jsonb, '{"price":"-220"}'::jsonb,
  '{"point":"218.5","price":"-110"}'::jsonb, '{"point":"218.5","price":"-110"}'::jsonb,
  2026, 1),
('nba_warriors_suns_w1', 'nba', 'NBA', 'Warriors', 'Suns', '2026-09-19', '10:00 PM', '2026-09-20 02:00:00+00', 'upcoming',
  '{"point":"-2.0","price":"-110"}'::jsonb, '{"point":"+2.0","price":"+110"}'::jsonb,
  '{"price":"-130"}'::jsonb, '{"price":"+110"}'::jsonb,
  '{"point":"226.5","price":"-110"}'::jsonb, '{"point":"226.5","price":"-110"}'::jsonb,
  2026, 1),
('nfl_packers_vikings_w3', 'nfl', 'NFL', 'Packers', 'Vikings', '2026-09-14', '1:00 PM', '2026-09-14 17:00:00+00', 'completed',
  '{"point":"+1.5","price":"-110"}'::jsonb, '{"point":"-1.5","price":"-110"}'::jsonb,
  '{"price":"+120"}'::jsonb, '{"price":"-140"}'::jsonb,
  '{"point":"45.5","price":"-110"}'::jsonb, '{"point":"45.5","price":"-110"}'::jsonb,
  2026, 3),
('nfl_49ers_seahawks_w3', 'nfl', 'NFL', '49ers', 'Seahawks', '2026-09-14', '4:05 PM', '2026-09-14 20:05:00+00', 'completed',
  '{"point":"-6.5","price":"-110"}'::jsonb, '{"point":"+6.5","price":"+110"}'::jsonb,
  '{"price":"-280"}'::jsonb, '{"price":"+230"}'::jsonb,
  '{"point":"41.5","price":"-110"}'::jsonb, '{"point":"41.5","price":"-110"}'::jsonb,
  2026, 3)
ON CONFLICT (event_id) DO NOTHING;
