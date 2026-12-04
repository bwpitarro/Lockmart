// LockMart Odds API Edge Function
// Fetches live sports odds from The Odds API (https://the-odds-api.com)
// The API key is stored as a server-side secret and never exposed to the frontend.
// Results are cached in the odds_cache table for 5 minutes to reduce API calls.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const ODDS_API_BASE = "https://api.the-odds-api.com/v4";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Sport keys supported by The Odds API
const SPORT_KEYS = [
  "americanfootball_nfl",
  "americanfootball_ncaaf",
  "basketball_nba",
  "baseball_mlb",
  "icehockey_nhl",
];

// Map The Odds API sport keys to LockMart sport keys
const SPORT_MAP: Record<string, { key: string; name: string }> = {
  americanfootball_nfl: { key: "nfl", name: "NFL" },
  americanfootball_ncaaf: { key: "ncaa", name: "NCAA" },
  basketball_nba: { key: "nba", name: "NBA" },
  baseball_mlb: { key: "mlb", name: "MLB" },
  icehockey_nhl: { key: "nhl", name: "NHL" },
};

// Map LockMart sport keys back to The Odds API sport keys
const LOCKMART_TO_ODDS_API: Record<string, string> = {
  nfl: "americanfootball_nfl",
  ncaa: "americanfootball_ncaaf",
  nba: "basketball_nba",
  mlb: "baseball_mlb",
  nhl: "icehockey_nhl",
};

interface OddsApiOutcome {
  name: string;
  description?: string;
  price: number;
  point?: number;
}

interface OddsApiMarket {
  key: string;
  outcomes: OddsApiOutcome[];
}

interface OddsApiBookmaker {
  key: string;
  title: string;
  markets: OddsApiMarket[];
}

interface OddsApiEvent {
  id: string;
  sport_key: string;
  sport_title: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: OddsApiBookmaker[];
}

interface OddsApiScoreEvent {
  id: string;
  sport_key: string;
  sport_title: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  scores: Array<{ name: string; score: string }>;
  completed: boolean;
}

interface NormalizedGame {
  event_id: string;
  sport_key: string;
  sport_name: string;
  away_team: string;
  home_team: string;
  game_date: string;
  game_time: string;
  commence_time: string;
  status: string;
  spread_away: { point: string; price: string };
  spread_home: { point: string; price: string };
  moneyline_away: { price: string };
  moneyline_home: { price: string };
  total_over: { point: string; price: string };
  total_under: { point: string; price: string };
  season: number;
  week: number;
}

interface PlayerProp {
  player_name: string;
  market: string;
  price: number;
  point?: number;
  selection?: string;
}

function getWeekNumber(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 1);
  const diff = (date.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
  return Math.ceil((diff + start.getDay() + 1) / 7);
}

function extractOdds(event: OddsApiEvent): NormalizedGame {
  const lmSport = SPORT_MAP[event.sport_key] || { key: event.sport_key, name: event.sport_title };
  const commence = new Date(event.commence_time);

  let spreadAway = { point: "", price: "" };
  let spreadHome = { point: "", price: "" };
  let moneylineAway = { price: "" };
  let moneylineHome = { price: "" };
  let totalOver = { point: "", price: "" };
  let totalUnder = { point: "", price: "" };

  const bookmaker = event.bookmakers?.[0];
  if (bookmaker) {
    for (const market of bookmaker.markets || []) {
      if (market.key === "spreads") {
        for (const outcome of market.outcomes) {
          if (outcome.name === event.away_team) {
            spreadAway = {
              point: outcome.point !== undefined ? (outcome.point > 0 ? `+${outcome.point}` : String(outcome.point)) : "",
              price: outcome.price !== undefined ? String(outcome.price) : "",
            };
          } else if (outcome.name === event.home_team) {
            spreadHome = {
              point: outcome.point !== undefined ? (outcome.point > 0 ? `+${outcome.point}` : String(outcome.point)) : "",
              price: outcome.price !== undefined ? String(outcome.price) : "",
            };
          }
        }
      } else if (market.key === "h2h") {
        for (const outcome of market.outcomes) {
          if (outcome.name === event.away_team) {
            moneylineAway = { price: String(outcome.price) };
          } else if (outcome.name === event.home_team) {
            moneylineHome = { price: String(outcome.price) };
          }
        }
      } else if (market.key === "totals") {
        for (const outcome of market.outcomes) {
          if (outcome.name === "Over") {
            totalOver = {
              point: outcome.point !== undefined ? String(outcome.point) : "",
              price: outcome.price !== undefined ? String(outcome.price) : "",
            };
          } else if (outcome.name === "Under") {
            totalUnder = {
              point: outcome.point !== undefined ? String(outcome.point) : "",
              price: outcome.price !== undefined ? String(outcome.price) : "",
            };
          }
        }
      }
    }
  }

  const now = new Date();
  const isCompleted = commence.getTime() < now.getTime();

  const cstDateString = commence.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const cstTimeString = commence.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Chicago" });

  return {
    event_id: event.id,
    sport_key: lmSport.key,
    sport_name: lmSport.name,
    away_team: event.away_team,
    home_team: event.home_team,
    game_date: cstDateString,
    game_time: cstTimeString,
    commence_time: event.commence_time,
    status: isCompleted ? "completed" : "upcoming",
    spread_away: spreadAway,
    spread_home: spreadHome,
    moneyline_away: moneylineAway,
    moneyline_home: moneylineHome,
    total_over: totalOver,
    total_under: totalUnder,
    season: commence.getFullYear(),
    week: getWeekNumber(commence),
  };
}

function extractPlayerProps(event: OddsApiEvent, marketKey: string): PlayerProp[] {
  const props: PlayerProp[] = [];
  const seen = new Set<string>();

  for (const bookmaker of event.bookmakers || []) {
    for (const market of bookmaker.markets || []) {
      if (market.key === marketKey) {
        for (const outcome of market.outcomes) {
          const playerName = outcome.description || outcome.name;
          if (playerName === 'No' || outcome.name === 'No') continue;
          const dedupeKey = `${playerName}:${outcome.name}:${outcome.point ?? ''}`;
          if (!seen.has(dedupeKey)) {
            seen.add(dedupeKey);
            props.push({
              player_name: playerName,
              market: marketKey,
              price: outcome.price,
              point: outcome.point,
              selection: outcome.name,
            });
          }
        }
      }
    }
    if (props.length > 0) break;
  }

  return props.sort((a, b) => {
    if (a.player_name < b.player_name) return -1;
    if (a.player_name > b.player_name) return 1;
    return (a.point ?? 0) - (b.point ?? 0);
  });
}

function getSupabaseClient() {
  const url = Deno.env.get("SUPABASE_URL") || Deno.env.get("VITE_SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey);
}

// Verify the scheduler's shared secret (stored server-side in the database;
// never exposed to the frontend). The platform requires the Authorization
// header to carry a valid JWT, so the scheduler sends its secret in the
// dedicated x-grading-secret header instead.
async function isAuthorizedGrader(sb: NonNullable<ReturnType<typeof getSupabaseClient>>, req: Request): Promise<boolean> {
  const token = (req.headers.get("x-grading-secret") || "").trim();
  if (!token) return false;
  const envSecret = Deno.env.get("GRADING_SECRET");
  if (envSecret && token === envSecret) return true;
  const { data, error } = await sb.rpc("verify_grading_secret", { p_secret: token });
  return !error && data === true;
}

// Grade a pick exactly once: the update only lands while the row is still
// 'pending', and every actual grade writes an auditable history row.
async function recordGrade(
  sb: NonNullable<ReturnType<typeof getSupabaseClient>>,
  pickId: string,
  result: string,
  source = "odds_api"
): Promise<boolean> {
  const { data, error } = await sb
    .from("picks")
    .update({ result, graded_at: new Date().toISOString(), grading_source: source })
    .eq("id", pickId)
    .eq("result", "pending")
    .select("id");
  if (error || !data || data.length === 0) return false;
  await sb.from("pick_grading_history").insert({
    pick_id: pickId,
    old_result: "pending",
    new_result: result,
    source,
  });
  return true;
}

async function getCached(key: string): Promise<{ payload: unknown; fetched_at: string } | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const cutoff = new Date(Date.now() - CACHE_TTL_MS).toISOString();
  const { data } = await sb
    .from("odds_cache")
    .select("payload, fetched_at")
    .eq("cache_key", key)
    .gt("fetched_at", cutoff)
    .maybeSingle();
  return data as { payload: unknown; fetched_at: string } | null;
}

// Serves the previous payload after the TTL has passed — used only when the
// upstream provider is unreachable, so users see old data labeled stale
// instead of an empty list.
async function getStaleCached(key: string): Promise<{ payload: unknown; fetched_at: string } | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data } = await sb
    .from("odds_cache")
    .select("payload, fetched_at")
    .eq("cache_key", key)
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as { payload: unknown; fetched_at: string } | null;
}

async function setCached(key: string, payload: unknown): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb
    .from("odds_cache")
    .upsert({ cache_key: key, payload, fetched_at: new Date().toISOString() }, { onConflict: "cache_key" });
}

// ============================================================
// Auto-fetch player stats from free public APIs
// ============================================================

function normalizeTeamName(name: string): string {
  return name.toLowerCase().trim().replace(/\./g, "");
}

function teamsMatch(name1: string, name2: string): boolean {
  const n1 = normalizeTeamName(name1);
  const n2 = normalizeTeamName(name2);
  if (n1 === n2) return true;
  if (n1.includes(n2) || n2.includes(n1)) return true;
  const words1 = n1.split(/\s+/).filter((w) => w.length > 2);
  const words2 = n2.split(/\s+/).filter((w) => w.length > 2);
  const last1 = words1[words1.length - 1];
  const last2 = words2[words2.length - 1];
  if (last1 && last2 && (last1 === last2 || last1.includes(last2) || last2.includes(last1))) return true;
  return false;
}

function formatDateForEspn(dateStr: string): string {
  const d = new Date(dateStr);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

function formatDateForMlb(dateStr: string): string {
  const d = new Date(dateStr);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Fetch NBA player stats from ESPN public API
async function fetchNbaPlayerStats(
  awayTeam: string,
  homeTeam: string,
  commenceTime: string
): Promise<Array<{ player_name: string; market: string; actual_value: number }>> {
  try {
    const dateStr = formatDateForEspn(commenceTime);
    const nextDay = new Date(new Date(commenceTime).getTime() + 24 * 60 * 60 * 1000);
    const dateStrNext = formatDateForEspn(nextDay.toISOString());
    const datesParam = `${dateStr}-${dateStrNext}`;

    const scoreboardUrl = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${datesParam}`;
    const scoreboardResp = await fetch(scoreboardUrl);
    if (!scoreboardResp.ok) return [];
    const scoreboard = await scoreboardResp.json() as {
      events?: Array<{
        id: string;
        competitions?: Array<{
          competitors?: Array<{ homeAway: string; team?: { displayName?: string } }>;
        }>;
      }>;
    };

    let espnGameId: string | null = null;
    for (const event of scoreboard.events || []) {
      for (const comp of event.competitions || []) {
        const competitors = comp.competitors || [];
        const home = competitors.find((c) => c.homeAway === "home");
        const away = competitors.find((c) => c.homeAway === "away");
        if (home?.team?.displayName && away?.team?.displayName) {
          if (teamsMatch(away.team.displayName, awayTeam) && teamsMatch(home.team.displayName, homeTeam)) {
            espnGameId = event.id;
            break;
          }
        }
      }
      if (espnGameId) break;
    }

    if (!espnGameId) return [];

    const summaryUrl = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${espnGameId}`;
    const summaryResp = await fetch(summaryUrl);
    if (!summaryResp.ok) return [];
    const summary = await summaryResp.json() as {
      boxscore?: {
        players?: Array<{
          team?: { displayName?: string };
          statistics?: Array<{
            labels?: string[];
            rows?: Array<{ athlete?: { displayName?: string }; stats?: string[] }>;
          }>;
        }>;
      };
    };

    const results: Array<{ player_name: string; market: string; actual_value: number }> = [];
    for (const team of summary.boxscore?.players || []) {
      for (const stat of team.statistics || []) {
        const labels = stat.labels || [];
        const ptsIdx = labels.indexOf("PTS");
        const rebIdx = labels.indexOf("REB");
        const astIdx = labels.indexOf("AST");
        for (const row of stat.rows || []) {
          const name = row.athlete?.displayName;
          if (!name) continue;
          const s = row.stats || [];
          if (ptsIdx >= 0) results.push({ player_name: name, market: "Points", actual_value: parseFloat(s[ptsIdx]) || 0 });
          if (rebIdx >= 0) results.push({ player_name: name, market: "Rebounds", actual_value: parseFloat(s[rebIdx]) || 0 });
          if (astIdx >= 0) results.push({ player_name: name, market: "Assists", actual_value: parseFloat(s[astIdx]) || 0 });
        }
      }
    }
    return results;
  } catch (err) {
    console.error("Error fetching NBA player stats from ESPN:", err);
    return [];
  }
}

// Fetch NHL player stats from ESPN public API
async function fetchNhlPlayerStats(
  awayTeam: string,
  homeTeam: string,
  commenceTime: string
): Promise<Array<{ player_name: string; market: string; actual_value: number }>> {
  try {
    const dateStr = formatDateForEspn(commenceTime);
    const nextDay = new Date(new Date(commenceTime).getTime() + 24 * 60 * 60 * 1000);
    const dateStrNext = formatDateForEspn(nextDay.toISOString());
    const datesParam = `${dateStr}-${dateStrNext}`;

    const scoreboardUrl = `https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=${datesParam}`;
    const scoreboardResp = await fetch(scoreboardUrl);
    if (!scoreboardResp.ok) return [];
    const scoreboard = await scoreboardResp.json() as {
      events?: Array<{
        id: string;
        competitions?: Array<{
          competitors?: Array<{ homeAway: string; team?: { displayName?: string } }>;
        }>;
      }>;
    };

    let espnGameId: string | null = null;
    for (const event of scoreboard.events || []) {
      for (const comp of event.competitions || []) {
        const competitors = comp.competitors || [];
        const home = competitors.find((c) => c.homeAway === "home");
        const away = competitors.find((c) => c.homeAway === "away");
        if (home?.team?.displayName && away?.team?.displayName) {
          if (teamsMatch(away.team.displayName, awayTeam) && teamsMatch(home.team.displayName, homeTeam)) {
            espnGameId = event.id;
            break;
          }
        }
      }
      if (espnGameId) break;
    }

    if (!espnGameId) return [];

    const summaryUrl = `https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/summary?event=${espnGameId}`;
    const summaryResp = await fetch(summaryUrl);
    if (!summaryResp.ok) return [];
    const summary = await summaryResp.json() as {
      boxscore?: {
        players?: Array<{
          team?: { displayName?: string };
          statistics?: Array<{
            labels?: string[];
            rows?: Array<{ athlete?: { displayName?: string }; stats?: string[] }>;
          }>;
        }>;
      };
    };

    const results: Array<{ player_name: string; market: string; actual_value: number }> = [];
    for (const team of summary.boxscore?.players || []) {
      for (const stat of team.statistics || []) {
        const labels = stat.labels || [];
        const goalsIdx = labels.indexOf("G");
        const assistsIdx = labels.indexOf("A");
        const ptsIdx = labels.indexOf("PTS");
        for (const row of stat.rows || []) {
          const name = row.athlete?.displayName;
          if (!name) continue;
          const s = row.stats || [];
          if (goalsIdx >= 0) results.push({ player_name: name, market: "Goals", actual_value: parseFloat(s[goalsIdx]) || 0 });
          if (assistsIdx >= 0) results.push({ player_name: name, market: "Assists", actual_value: parseFloat(s[assistsIdx]) || 0 });
          if (ptsIdx >= 0) results.push({ player_name: name, market: "Points", actual_value: parseFloat(s[ptsIdx]) || 0 });
        }
      }
    }
    return results;
  } catch (err) {
    console.error("Error fetching NHL player stats from ESPN:", err);
    return [];
  }
}

// Fetch NFL TD scorers from ESPN public API
async function fetchNflTdScorers(
  awayTeam: string,
  homeTeam: string,
  commenceTime: string
): Promise<Array<{ player_name: string; did_score_td: boolean }>> {
  try {
    const dateStr = formatDateForEspn(commenceTime);
    // Also try the day after in case of late/night games
    const nextDay = new Date(new Date(commenceTime).getTime() + 24 * 60 * 60 * 1000);
    const dateStrNext = formatDateForEspn(nextDay.toISOString());
    const datesParam = `${dateStr}-${dateStrNext}`;

    const scoreboardUrl = `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${datesParam}`;
    const scoreboardResp = await fetch(scoreboardUrl);
    if (!scoreboardResp.ok) return [];
    const scoreboard = await scoreboardResp.json() as {
      events?: Array<{
        id: string;
        status?: { type?: { completed?: boolean } };
        competitions?: Array<{
          competitors?: Array<{ homeAway: string; team?: { displayName?: string }; score?: string }>;
        }>;
      }>;
    };

    let espnGameId: string | null = null;
    for (const event of scoreboard.events || []) {
      for (const comp of event.competitions || []) {
        const competitors = comp.competitors || [];
        const home = competitors.find((c) => c.homeAway === "home");
        const away = competitors.find((c) => c.homeAway === "away");
        if (home?.team?.displayName && away?.team?.displayName) {
          if (teamsMatch(away.team.displayName, awayTeam) && teamsMatch(home.team.displayName, homeTeam)) {
            espnGameId = event.id;
            break;
          }
        }
      }
      if (espnGameId) break;
    }

    if (!espnGameId) return [];

    const summaryUrl = `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${espnGameId}`;
    const summaryResp = await fetch(summaryUrl);
    if (!summaryResp.ok) return [];
    const summary = await summaryResp.json() as {
      scoringPlays?: Array<{
        scoringType?: string;
        athletesInvolved?: Array<{ displayName?: string; name?: string }>;
      }>;
      boxscore?: {
        teams?: Array<{
          team?: { displayName?: string };
          statistics?: Array<{
            type?: string;
            labels?: string[];
            rows?: Array<{ athlete?: { displayName?: string }; stats?: string[] }>;
          }>;
        }>;
      };
    };

    const tdScorers = new Set<string>();
    for (const play of summary.scoringPlays || []) {
      if (play.scoringType === "touchdown") {
        for (const athlete of play.athletesInvolved || []) {
          const name = athlete.displayName || athlete.name;
          if (name) tdScorers.add(name);
        }
      }
    }

    // Also collect all players from the boxscore so we can mark non-scorers as LOSS
    const allPlayers = new Set<string>();
    if (summary.boxscore?.teams) {
      for (const team of summary.boxscore.teams) {
        for (const stat of team.statistics || []) {
          if (stat.type === "offensive" || stat.type === "defensive" || stat.type === "receiving" || stat.type === "rushing" || stat.type === "passing") {
            for (const row of stat.rows || []) {
              const name = row.athlete?.displayName;
              if (name) allPlayers.add(name);
            }
          }
        }
      }
    }

    const results: Array<{ player_name: string; did_score_td: boolean }> = [];
    for (const scorer of tdScorers) {
      results.push({ player_name: scorer, did_score_td: true });
    }
    for (const player of allPlayers) {
      if (!tdScorers.has(player)) {
        results.push({ player_name: player, did_score_td: false });
      }
    }

    return results;
  } catch (err) {
    console.error("Error fetching NFL TD scorers from ESPN:", err);
    return [];
  }
}

// Fetch MLB player stats from MLB Stats API (free, no key required)
async function fetchMlbPlayerStats(
  awayTeam: string,
  homeTeam: string,
  commenceTime: string
): Promise<Array<{ player_name: string; market: string; actual_value: number }>> {
  try {
    // Search a 3-day window to handle timezone differences between UTC commence time and local game time
    const baseDate = new Date(commenceTime);
    const dates: string[] = [];
    for (let offset = -1; offset <= 1; offset++) {
      const d = new Date(baseDate.getTime() + offset * 24 * 60 * 60 * 1000);
      dates.push(formatDateForMlb(d.toISOString()));
    }

    let gamePk: number | null = null;
    for (const dateStr of dates) {
      if (gamePk) break;
      const scheduleUrl = `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${dateStr}`;
      const scheduleResp = await fetch(scheduleUrl);
      if (!scheduleResp.ok) continue;
      const schedule = await scheduleResp.json() as {
        dates?: Array<{
          games?: Array<{
            gamePk: number;
            status?: { codedGameState?: string };
            teams?: {
              away?: { team?: { name?: string; clubName?: string } };
              home?: { team?: { name?: string; clubName?: string } };
            };
          }>;
        }>;
      };

      for (const dateEntry of schedule.dates || []) {
        for (const game of dateEntry.games || []) {
          const gameState = game.status?.codedGameState;
          if (gameState !== "F" && gameState !== "O") continue; // Only use finished games
          const awayName = game.teams?.away?.team?.name || game.teams?.away?.team?.clubName || "";
          const homeName = game.teams?.home?.team?.name || game.teams?.home?.team?.clubName || "";
          if (teamsMatch(awayName, awayTeam) && teamsMatch(homeName, homeTeam)) {
            gamePk = game.gamePk;
            break;
          }
        }
        if (gamePk) break;
      }
    }

    if (!gamePk) return [];

    const boxscoreUrl = `https://statsapi.mlb.com/api/v1/game/${gamePk}/boxscore`;
    const boxscoreResp = await fetch(boxscoreUrl);
    if (!boxscoreResp.ok) return [];
    const boxscore = await boxscoreResp.json() as {
      teams?: {
        away?: {
          players?: Record<string, {
            person?: { fullName?: string };
            stats?: {
              batting?: { hits?: string; homeRuns?: string };
              pitching?: { strikeouts?: string; strikeOuts?: string };
            };
          }>;
        };
        home?: {
          players?: Record<string, {
            person?: { fullName?: string };
            stats?: {
              batting?: { hits?: string; homeRuns?: string };
              pitching?: { strikeouts?: string; strikeOuts?: string };
            };
          }>;
        };
      };
    };

    const results: Array<{ player_name: string; market: string; actual_value: number }> = [];

    for (const side of ["away", "home"] as const) {
      const players = boxscore.teams?.[side]?.players;
      if (!players) continue;
      for (const playerKey of Object.keys(players)) {
        const player = players[playerKey];
        const name = player.person?.fullName;
        if (!name) continue;

        const batting = player.stats?.batting;
        const pitching = player.stats?.pitching;

        if (batting) {
          const hits = parseFloat(batting.hits || "0") || 0;
          const hrs = parseFloat(batting.homeRuns || "0") || 0;
          results.push({ player_name: name, market: "Hits", actual_value: hits });
          results.push({ player_name: name, market: "Home Runs", actual_value: hrs });
        }
        if (pitching) {
          const ks = parseFloat(pitching.strikeouts || pitching.strikeOuts || "0") || 0;
          results.push({ player_name: name, market: "Strikeouts (P)", actual_value: ks });
        }
      }
    }

    return results;
  } catch (err) {
    console.error("Error fetching MLB player stats:", err);
    return [];
  }
}

// Auto-fetch and store player stats for prop picks that don't have stats yet
async function autoFetchPlayerStats(
  sb: ReturnType<typeof getSupabaseClient>,
  propPicks: Array<Record<string, unknown>>,
  gameRows: Array<Record<string, unknown>>
): Promise<void> {
  if (!sb || propPicks.length === 0) return;

  // Group prop picks by event_id and sport
  const eventInfoMap = new Map<string, { sport: string; away: string; home: string; commence: string }>();
  for (const g of gameRows) {
    const eventId = g.event_id as string;
    eventInfoMap.set(eventId, {
      sport: g.sport_key as string,
      away: g.away_team as string,
      home: g.home_team as string,
      commence: (g as { commence_time?: string }).commence_time || new Date().toISOString(),
    });
  }

  // Don't fetch stats for games that haven't started yet
  const now = Date.now();
  const propEventIds = [...new Set(propPicks.map((p) => p.event_id as string))];
  const { data: existingStats } = await sb
    .from("player_stats")
    .select("event_id")
    .in("event_id", propEventIds);

  const eventsWithStats = new Set((existingStats || []).map((s) => (s as { event_id: string }).event_id));
  const eventsNeedingStats = propEventIds.filter((eid) => !eventsWithStats.has(eid));

  for (const eventId of eventsNeedingStats) {
    const info = eventInfoMap.get(eventId);
    if (!info) continue;
    const commenceMs = new Date(info.commence).getTime();
    if (commenceMs > now) continue; // Game hasn't started yet

    let statsToStore: Array<{ game_id: string | null; event_id: string; player_name: string; market: string; actual_value: number; did_score_td: boolean }> = [];

    if (info.sport === "nfl") {
      const tdScorers = await fetchNflTdScorers(info.away, info.home, info.commence);
      const gameRow = gameRows.find((g) => g.event_id === eventId);
      const gameId = (gameRow as { id?: string })?.id || null;
      for (const scorer of tdScorers) {
        statsToStore.push({
          game_id: gameId,
          event_id: eventId,
          player_name: scorer.player_name,
          market: "Anytime TD",
          actual_value: scorer.did_score_td ? 1 : 0,
          did_score_td: scorer.did_score_td,
        });
      }
    } else if (info.sport === "mlb") {
      const mlbStats = await fetchMlbPlayerStats(info.away, info.home, info.commence);
      const gameRow = gameRows.find((g) => g.event_id === eventId);
      const gameId = (gameRow as { id?: string })?.id || null;
      for (const stat of mlbStats) {
        statsToStore.push({
          game_id: gameId,
          event_id: eventId,
          player_name: stat.player_name,
          market: stat.market,
          actual_value: stat.actual_value,
          did_score_td: false,
        });
      }
    } else if (info.sport === "nba") {
      const nbaStats = await fetchNbaPlayerStats(info.away, info.home, info.commence);
      const gameRow = gameRows.find((g) => g.event_id === eventId);
      const gameId = (gameRow as { id?: string })?.id || null;
      for (const stat of nbaStats) {
        statsToStore.push({
          game_id: gameId,
          event_id: eventId,
          player_name: stat.player_name,
          market: stat.market,
          actual_value: stat.actual_value,
          did_score_td: false,
        });
      }
    } else if (info.sport === "nhl") {
      const nhlStats = await fetchNhlPlayerStats(info.away, info.home, info.commence);
      const gameRow = gameRows.find((g) => g.event_id === eventId);
      const gameId = (gameRow as { id?: string })?.id || null;
      for (const stat of nhlStats) {
        statsToStore.push({
          game_id: gameId,
          event_id: eventId,
          player_name: stat.player_name,
          market: stat.market,
          actual_value: stat.actual_value,
          did_score_td: false,
        });
      }
    }

    if (statsToStore.length > 0) {
      await sb.from("player_stats")
        .upsert(statsToStore, { onConflict: "event_id,player_name,market" });
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const sport = url.searchParams.get("sport") || "all";
    const eventFilter = url.searchParams.get("event");
    const props = url.searchParams.get("props") === "true";
    const grade = url.searchParams.get("grade") === "true";
    const apiKey = Deno.env.get("THE_ODDS_API_KEY");

    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: "THE_ODDS_API_KEY is not configured.",
          games: [],
          using_mock: true,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- Player Props mode ---
    if (props && eventFilter) {
      const oddsApiSport = LOCKMART_TO_ODDS_API[sport] || sport;
      const cacheKey = `props:${oddsApiSport}:${eventFilter}`;

      const cached = await getCached(cacheKey);
      if (cached) {
        return new Response(
          JSON.stringify({ ...cached.payload as Record<string, unknown>, cached: true }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Determine which markets to fetch based on sport
      let marketsToFetch: string[];
      if (oddsApiSport === "americanfootball_nfl") {
        marketsToFetch = ["player_anytime_td"];
      } else if (oddsApiSport === "baseball_mlb") {
        marketsToFetch = ["batter_hits", "batter_home_runs", "pitcher_strikeouts"];
      } else if (oddsApiSport === "basketball_nba") {
        marketsToFetch = ["player_points", "player_rebounds", "player_assists"];
      } else if (oddsApiSport === "icehockey_nhl") {
        marketsToFetch = ["player_goals", "player_assists", "player_points"];
      } else {
        marketsToFetch = ["player_anytime_td"];
      }

      const marketsParam = marketsToFetch.join(",");
      const propsUrl = `${ODDS_API_BASE}/sports/${oddsApiSport}/events/${eventFilter}/odds?apiKey=${apiKey}&regions=us&markets=${marketsParam}&oddsFormat=american`;
      const response = await fetch(propsUrl);

      if (!response.ok) {
        const errText = await response.text();
        let userMessage = 'Unable to load player props right now.';
        try {
          const errJson = JSON.parse(errText);
          if (errJson.error_code === 'OUT_OF_USAGE_CREDITS') {
            userMessage = 'Player props are temporarily unavailable. The monthly odds quota has been reached.';
          } else if (response.status === 404) {
            userMessage = 'No player props available for this game.';
          } else if (response.status === 422) {
            userMessage = 'Player props are not offered for this sport or market.';
          }
        } catch { /* keep default */ }
        return new Response(
          JSON.stringify({ error: userMessage, props: [], using_mock: false }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const eventData = (await response.json()) as OddsApiEvent;
      const allProps: PlayerProp[] = [];
      for (const mk of marketsToFetch) {
        allProps.push(...extractPlayerProps(eventData, mk));
      }
      const result = { props: allProps, using_mock: false };

      await setCached(cacheKey, result);

      return new Response(
        JSON.stringify(result),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- Pick grading mode ---
    if (grade) {
      const sb = getSupabaseClient();
      if (!sb) {
        return new Response(
          JSON.stringify({ error: "Database not configured", graded: 0 }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Scheduler/auth checks: a cron run must carry the shared secret.
      // Logged-in users (existing app behavior) may also trigger grading,
      // but cron runs are the only fully automated path.
      const runIdFromHeader = req.headers.get("x-grading-run-id");
      const isCronRun = !!runIdFromHeader;
      if (isCronRun) {
        const authorized = await isAuthorizedGrader(sb, req);
        if (!authorized) {
          return new Response(
            JSON.stringify({ error: "Unauthorized grading run" }),
            { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      const runId = runIdFromHeader || `manual_${Date.now()}`;
      const { data: claimed, error: claimError } = await sb.rpc("claim_grading_run", { p_run_id: runId, p_source: isCronRun ? "cron" : "user" });
      if (claimError || !claimed) {
        return new Response(
          JSON.stringify({ graded: 0, skipped: true, reason: claimError ? "claim_failed" : "another run active" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      try {

      const { data: pendingPicks } = await sb
        .from("picks")
        .select("id, event_id, market, selection, line, game_id, sport_key")
        .eq("result", "pending");

      if (!pendingPicks || pendingPicks.length === 0) {
        await sb.rpc("finish_grading_run", {
          p_run_id: runId,
          p_status: "success",
          p_graded: 0,
          p_pending: 0,
          p_details: JSON.stringify({ note: "no pending picks" }),
        });
        return new Response(
          JSON.stringify({ graded: 0, message: "No pending picks to grade" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const eventIds = [...new Set(pendingPicks.map((p) => p.event_id))];
      const sportForEvent = new Map<string, string>();
      const { data: gameRows } = await sb
        .from("games")
        .select("id, event_id, sport_key, away_team, home_team, commence_time")
        .in("event_id", eventIds);

      for (const g of gameRows || []) {
        const oddsSport = LOCKMART_TO_ODDS_API[(g as { sport_key: string }).sport_key] || (g as { sport_key: string }).sport_key;
        sportForEvent.set((g as { event_id: string }).event_id, oddsSport);
      }

      // Identify prop picks (need player_stats) vs game picks (need scores)
      const PROP_MARKETS = ["Anytime TD", "Hits", "Home Runs", "Strikeouts (P)", "Points", "Rebounds", "Assists", "Goals"];
      const propPicks = pendingPicks.filter((p) => PROP_MARKETS.includes((p as { market: string }).market));
      const gamePicks = pendingPicks.filter((p) => !PROP_MARKETS.includes((p as { market: string }).market));

      // Auto-fetch player stats from public APIs for events that don't have stats yet
      if (propPicks.length > 0) {
        await autoFetchPlayerStats(sb, propPicks as Array<Record<string, unknown>>, (gameRows || []) as Array<Record<string, unknown>>);
      }

      // Fetch player stats for prop grading (now includes auto-fetched data)
      const playerStatsMap = new Map<string, Array<{ player_name: string; market: string; actual_value: number; did_score_td: boolean }>>();
      if (propPicks.length > 0) {
        const propEventIds = [...new Set(propPicks.map((p) => p.event_id))];
        const { data: statsRows } = await sb
          .from("player_stats")
          .select("event_id, player_name, market, actual_value, did_score_td")
          .in("event_id", propEventIds);

        for (const s of (statsRows as Array<{ event_id: string; player_name: string; market: string; actual_value: number; did_score_td: boolean }>) || []) {
          const key = s.event_id;
          if (!playerStatsMap.has(key)) playerStatsMap.set(key, []);
          playerStatsMap.get(key)!.push({ player_name: s.player_name, market: s.market, actual_value: Number(s.actual_value), did_score_td: s.did_score_td });
        }
      }

      // Grade game picks (existing logic)
      const sportGroups = new Map<string, string[]>();
      for (const eid of eventIds) {
        const spt = sportForEvent.get(eid);
        if (!spt) continue;
        if (!sportGroups.has(spt)) sportGroups.set(spt, []);
        sportGroups.get(spt)!.push(eid);
      }

      const eventScores = new Map<string, { away: number; home: number; completed: boolean }>();
      const eventTeams = new Map<string, { away: string; home: string }>();
      for (const g of gameRows || []) {
        eventTeams.set((g as { event_id: string }).event_id, {
          away: (g as { away_team: string }).away_team,
          home: (g as { home_team: string }).home_team,
        });
      }

      for (const [oddsSport, eids] of sportGroups) {
        try {
          const scoresUrl = `${ODDS_API_BASE}/sports/${oddsSport}/scores/?apiKey=${apiKey}&daysFrom=3&eventIds=${eids.join(",")}`;
          const response = await fetch(scoresUrl);
          if (!response.ok) continue;
          const scoreEvents = (await response.json()) as OddsApiScoreEvent[];
          for (const se of scoreEvents) {
            if (!se.completed) continue;
            const teams = eventTeams.get(se.id);
            if (!teams) continue;
            let awayScore: number | null = null;
            let homeScore: number | null = null;
            for (const s of se.scores || []) {
              if (s.name === teams.away) awayScore = parseFloat(s.score);
              else if (s.name === teams.home) homeScore = parseFloat(s.score);
            }
            if (awayScore !== null && homeScore !== null) {
              eventScores.set(se.id, { away: awayScore, home: homeScore, completed: true });
              await sb.from("games").update({
                away_score: awayScore,
                home_score: homeScore,
                status: "completed",
                score_source: "the_odds_api",
                score_updated_at: new Date().toISOString(),
              }).eq("event_id", se.id);
            }
          }
        } catch (err) {
          console.error(`Error fetching scores for ${oddsSport}:`, err);
        }
      }

      let graded = 0;

      // Grade game-level picks (Spread, Moneyline, Total)
      for (const pick of gamePicks) {
        const scores = eventScores.get((pick as { event_id: string }).event_id);
        if (!scores || !scores.completed) continue;

        const market = (pick as { market: string }).market;
        const selection = (pick as { selection: string }).selection;
        const line = (pick as { line: string }).line;
        const pickId = (pick as { id: string }).id;

        let result = "pending";
        const margin = scores.home - scores.away;

        if (market === "Moneyline") {
          if (margin > 0 && selection === (eventTeams.get((pick as { event_id: string }).event_id)?.home || "")) result = "WIN";
          else if (margin < 0 && selection === (eventTeams.get((pick as { event_id: string }).event_id)?.away || "")) result = "WIN";
          else if (margin === 0) result = "PUSH";
          else result = "LOSS";
        } else if (market === "Spread") {
          const lineNum = parseFloat(line.replace("+", "")) || 0;
          const teams = eventTeams.get((pick as { event_id: string }).event_id);
          if (!teams) continue;
          if (selection === teams.away) {
            const adjusted = scores.away + lineNum;
            if (adjusted > scores.home) result = "WIN";
            else if (adjusted === scores.home) result = "PUSH";
            else result = "LOSS";
          } else {
            const adjusted = scores.home + lineNum;
            if (adjusted > scores.away) result = "WIN";
            else if (adjusted === scores.away) result = "PUSH";
            else result = "LOSS";
          }
        } else if (market === "Total") {
          const total = scores.away + scores.home;
          const pointNum = parseFloat(line) || 0;
          if (selection === "Over") {
            if (total > pointNum) result = "WIN";
            else if (total === pointNum) result = "PUSH";
            else result = "LOSS";
          } else {
            if (total < pointNum) result = "WIN";
            else if (total === pointNum) result = "PUSH";
            else result = "LOSS";
          }
        }

        if (result !== "pending") {
          await recordGrade(sb, pickId, result);
          graded++;
        }
      }

      // Build set of completed event IDs (from scores fetch)
      const completedEventIds = new Set(eventScores.keys());

      // Grade player prop picks using player_stats table
      for (const pick of propPicks) {
        const market = (pick as { market: string }).market;
        const selection = (pick as { selection: string }).selection;
        const line = (pick as { line: string }).line;
        const pickId = (pick as { id: string }).id;
        const eventId = (pick as { event_id: string }).event_id;

        // Only grade prop picks for games that are confirmed completed
        if (!completedEventIds.has(eventId)) continue;

        const stats = playerStatsMap.get(eventId);
        if (!stats || stats.length === 0) continue;

        let result = "pending";

        if (market === "Anytime TD") {
          // selection = player_name, WIN if did_score_td is true
          // Try exact match first, then fuzzy match on last name
          let stat = stats.find((s) => s.player_name === selection && s.market === "Anytime TD");
          if (!stat) {
            const pickLastName = selection.split(" ").pop()?.toLowerCase() || "";
            stat = stats.find((s) => {
              const statLastName = s.player_name.split(" ").pop()?.toLowerCase() || "";
              return s.market === "Anytime TD" && pickLastName && statLastName && pickLastName === statLastName;
            });
          }
          if (stat) {
            result = stat.did_score_td ? "WIN" : "LOSS";
          }
        } else if (market === "Hits" || market === "Home Runs" || market === "Strikeouts (P)" || market === "Points" || market === "Rebounds" || market === "Assists" || market === "Goals") {
          // selection = "PlayerName Over/Under", line = point
          const overUnderMatch = selection.match(/^(.+?)\s+(Over|Under)$/i);
          if (overUnderMatch) {
            const playerName = overUnderMatch[1];
            const side = overUnderMatch[2].toLowerCase();
            const pointNum = parseFloat(line) || 0;

            // Try exact match first, then fuzzy match on last name
            let stat = stats.find((s) => s.player_name === playerName && s.market === market);
            if (!stat) {
              const pickLastName = playerName.split(" ").pop()?.toLowerCase() || "";
              stat = stats.find((s) => {
                const statLastName = s.player_name.split(" ").pop()?.toLowerCase() || "";
                return s.market === market && pickLastName && statLastName && pickLastName === statLastName;
              });
            }
            if (stat) {
              const actual = stat.actual_value;
              if (side === "over") {
                if (actual > pointNum) result = "WIN";
                else if (actual === pointNum) result = "PUSH";
                else result = "LOSS";
              } else {
                if (actual < pointNum) result = "WIN";
                else if (actual === pointNum) result = "PUSH";
                else result = "LOSS";
              }
            }
          }
        }

        if (result !== "pending") {
          await recordGrade(sb, pickId, result);
          graded++;
        }
      }

      // ============================================================
      // Grade parlay legs (same logic as picks, but on parlay_legs table)
      // ============================================================
      const { data: pendingLegs } = await sb
        .from("parlay_legs")
        .select("id, parlay_id, event_id, market, selection, line")
        .eq("result", "pending");

      if (pendingLegs && pendingLegs.length > 0) {
        const legEventIds = [...new Set(pendingLegs.map((l) => (l as { event_id: string }).event_id))];

        // Fetch scores for parlay leg events that weren't already fetched above
        const missingEventIds = legEventIds.filter((eid) => !eventScores.has(eid));
        const missingSportGroups = new Map<string, string[]>();
        for (const eid of missingEventIds) {
          const spt = sportForEvent.get(eid);
          if (!spt) {
            // Look up sport from games table
            const { data: g } = await sb
              .from("games")
              .select("event_id, sport_key, away_team, home_team")
              .eq("event_id", eid)
              .maybeSingle();
            if (g) {
              const oddsSport2 = LOCKMART_TO_ODDS_API[(g as { sport_key: string }).sport_key] || (g as { sport_key: string }).sport_key;
              sportForEvent.set(eid, oddsSport2);
              eventTeams.set(eid, {
                away: (g as { away_team: string }).away_team,
                home: (g as { home_team: string }).home_team,
              });
              if (!missingSportGroups.has(oddsSport2)) missingSportGroups.set(oddsSport2, []);
              missingSportGroups.get(oddsSport2)!.push(eid);
            }
          } else {
            if (!missingSportGroups.has(spt)) missingSportGroups.set(spt, []);
            missingSportGroups.get(spt)!.push(eid);
          }
        }

        for (const [oddsSport, eids] of missingSportGroups) {
          try {
            const scoresUrl = `${ODDS_API_BASE}/sports/${oddsSport}/scores/?apiKey=${apiKey}&daysFrom=3&eventIds=${eids.join(",")}`;
            const response = await fetch(scoresUrl);
            if (!response.ok) continue;
            const scoreEvents = (await response.json()) as OddsApiScoreEvent[];
            for (const se of scoreEvents) {
              if (!se.completed) continue;
              const teams = eventTeams.get(se.id);
              if (!teams) continue;
              let awayScore: number | null = null;
              let homeScore: number | null = null;
              for (const s of se.scores || []) {
                if (s.name === teams.away) awayScore = parseFloat(s.score);
                else if (s.name === teams.home) homeScore = parseFloat(s.score);
              }
              if (awayScore !== null && homeScore !== null) {
                eventScores.set(se.id, { away: awayScore, home: homeScore, completed: true });
                await sb.from("games").update({
                  away_score: awayScore,
                  home_score: homeScore,
                  status: "completed",
                }).eq("event_id", se.id);
              }
            }
          } catch (err) {
            console.error(`Error fetching scores for parlay legs (${oddsSport}):`, err);
          }
        }

        // Fetch player stats for parlay leg prop picks
        const PROP_MARKETS_LEG = ["Anytime TD", "Hits", "Home Runs", "Strikeouts (P)", "Points", "Rebounds", "Assists", "Goals"];
        const legPropPicks = pendingLegs.filter((l) => PROP_MARKETS_LEG.includes((l as { market: string }).market));
        if (legPropPicks.length > 0) {
          const legPropEventIds = [...new Set(legPropPicks.map((l) => (l as { event_id: string }).event_id))];

          // Auto-fetch stats for leg events that don't have stats yet (same as picks)
          const { data: existingLegStats } = await sb
            .from("player_stats")
            .select("event_id")
            .in("event_id", legPropEventIds);
          const legEventsWithStats = new Set((existingLegStats || []).map((s) => (s as { event_id: string }).event_id));
          const legEventsNeedingStats = legPropEventIds.filter((eid) => !legEventsWithStats.has(eid));

          if (legEventsNeedingStats.length > 0) {
            // Build gameRows-like array for autoFetchPlayerStats
            const legGameRows: Array<Record<string, unknown>> = [];
            for (const eid of legEventsNeedingStats) {
              const spt = sportForEvent.get(eid);
              const teams = eventTeams.get(eid);
              if (spt && teams) {
                const lmSportKey = Object.entries(LOCKMART_TO_ODDS_API).find(([, v]) => v === spt)?.[0] || spt;
                legGameRows.push({
                  event_id: eid,
                  sport_key: lmSportKey,
                  away_team: teams.away,
                  home_team: teams.home,
                  commence_time: new Date().toISOString(),
                });
              }
            }
            // Fetch commence_time from games table for accurate stat fetching
            for (const row of legGameRows) {
              const { data: g } = await sb.from("games").select("commence_time").eq("event_id", (row as { event_id: string }).event_id).maybeSingle();
              if (g) (row as { commence_time?: string }).commence_time = (g as { commence_time?: string }).commence_time;
            }
            await autoFetchPlayerStats(sb, legPropPicks as Array<Record<string, unknown>>, legGameRows);
          }

          const { data: legStatsRows } = await sb
            .from("player_stats")
            .select("event_id, player_name, market, actual_value, did_score_td")
            .in("event_id", legPropEventIds);
          for (const s of (legStatsRows as Array<{ event_id: string; player_name: string; market: string; actual_value: number; did_score_td: boolean }>) || []) {
            if (!playerStatsMap.has(s.event_id)) playerStatsMap.set(s.event_id, []);
            playerStatsMap.get(s.event_id)!.push({ player_name: s.player_name, market: s.market, actual_value: Number(s.actual_value), did_score_td: s.did_score_td });
          }
        }

        const updatedParlayIds = new Set<string>();

        for (const leg of pendingLegs) {
          const scores = eventScores.get((leg as { event_id: string }).event_id);
          const legId = (leg as { id: string }).id;
          const parlayId = (leg as { parlay_id: string }).parlay_id;
          const market = (leg as { market: string }).market;
          const selection = (leg as { selection: string }).selection;
          const line = (leg as { line: string }).line;
          const eventId = (leg as { event_id: string }).event_id;

          let legResult = "pending";

          if (PROP_MARKETS_LEG.includes(market)) {
            // Prop pick grading
            const stats = playerStatsMap.get(eventId);
            if (!stats || stats.length === 0) continue;
            if (!eventScores.has(eventId)) continue;

            if (market === "Anytime TD") {
              let stat = stats.find((s) => s.player_name === selection && s.market === "Anytime TD");
              if (!stat) {
                const pickLastName = selection.split(" ").pop()?.toLowerCase() || "";
                stat = stats.find((s) => {
                  const statLastName = s.player_name.split(" ").pop()?.toLowerCase() || "";
                  return s.market === "Anytime TD" && pickLastName && statLastName && pickLastName === statLastName;
                });
              }
              if (stat) legResult = stat.did_score_td ? "win" : "loss";
            } else if (market === "Points" || market === "Rebounds" || market === "Assists" || market === "Goals" || market === "Hits" || market === "Home Runs" || market === "Strikeouts (P)") {
              const overUnderMatch = selection.match(/^(.+?)\s+(Over|Under)$/i);
              if (overUnderMatch) {
                const playerName = overUnderMatch[1];
                const side = overUnderMatch[2].toLowerCase();
                const pointNum = parseFloat(line) || 0;
                let stat = stats.find((s) => s.player_name === playerName && s.market === market);
                if (!stat) {
                  const pickLastName = playerName.split(" ").pop()?.toLowerCase() || "";
                  stat = stats.find((s) => {
                    const statLastName = s.player_name.split(" ").pop()?.toLowerCase() || "";
                    return s.market === market && pickLastName && statLastName && pickLastName === statLastName;
                  });
                }
                if (stat) {
                  const actual = stat.actual_value;
                  if (side === "over") {
                    if (actual > pointNum) legResult = "win";
                    else if (actual === pointNum) legResult = "push";
                    else legResult = "loss";
                  } else {
                    if (actual < pointNum) legResult = "win";
                    else if (actual === pointNum) legResult = "push";
                    else legResult = "loss";
                  }
                }
              }
            }
          } else if (scores && scores.completed) {
            // Game pick grading
            const margin = scores.home - scores.away;
            const teams = eventTeams.get(eventId);

            if (market === "Moneyline") {
              if (margin > 0 && selection === (teams?.home || "")) legResult = "win";
              else if (margin < 0 && selection === (teams?.away || "")) legResult = "win";
              else if (margin === 0) legResult = "push";
              else legResult = "loss";
            } else if (market === "Spread") {
              const lineNum = parseFloat(line.replace("+", "")) || 0;
              if (!teams) continue;
              if (selection === teams.away) {
                const adjusted = scores.away + lineNum;
                if (adjusted > scores.home) legResult = "win";
                else if (adjusted === scores.home) legResult = "push";
                else legResult = "loss";
              } else {
                const adjusted = scores.home + lineNum;
                if (adjusted > scores.away) legResult = "win";
                else if (adjusted === scores.away) legResult = "push";
                else legResult = "loss";
              }
            } else if (market === "Total") {
              const total = scores.away + scores.home;
              const pointNum = parseFloat(line) || 0;
              if (selection === "Over") {
                if (total > pointNum) legResult = "win";
                else if (total === pointNum) legResult = "push";
                else legResult = "loss";
              } else {
                if (total < pointNum) legResult = "win";
                else if (total === pointNum) legResult = "push";
                else legResult = "loss";
              }
            }
          }

          if (legResult !== "pending") {
            await sb.from("parlay_legs").update({ result: legResult }).eq("id", legId).eq("result", "pending");
            updatedParlayIds.add(parlayId);
            graded++;
          }
        }

        // Update overall parlay status based on leg results
        for (const parlayId of updatedParlayIds) {
          const { data: allLegs } = await sb
            .from("parlay_legs")
            .select("result")
            .eq("parlay_id", parlayId);

          if (!allLegs) continue;

          const wins = allLegs.filter((l) => (l as { result: string }).result === "win").length;
          const losses = allLegs.filter((l) => (l as { result: string }).result === "loss").length;
          const pushes = allLegs.filter((l) => (l as { result: string }).result === "push").length;
          const pending = allLegs.filter((l) => (l as { result: string }).result === "pending").length;

          let parlayStatus = "pending";
          if (losses > 0) {
            parlayStatus = "loss";
          } else if (pending === 0) {
            // All legs resolved, no losses
            if (pushes > 0 && wins === 0) parlayStatus = "push";
            else parlayStatus = "win";
          }

          await sb.from("parlays").update({ status: parlayStatus }).eq("id", parlayId);
        }
      }

      await sb.rpc("finish_grading_run", {
        p_run_id: runId,
        p_status: "success",
        p_graded: graded,
        p_pending: pendingPicks.length - graded,
      });

      return new Response(
        JSON.stringify({ graded, totalPending: pendingPicks.length }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
      } catch (gradeErr) {
        const msg = gradeErr instanceof Error ? gradeErr.message : String(gradeErr);
        await sb.rpc("finish_grading_run", {
          p_run_id: runId,
          p_status: "error",
          p_error: msg.slice(0, 1000),
        });
        return new Response(
          JSON.stringify({ error: msg, graded: 0 }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // --- Normal games mode ---
    let sportsToFetch: string[];
    if (sport === "all") {
      sportsToFetch = SPORT_KEYS;
    } else if (LOCKMART_TO_ODDS_API[sport]) {
      sportsToFetch = [LOCKMART_TO_ODDS_API[sport]];
    } else {
      sportsToFetch = [sport];
    }

    // A per-sport request may be served from the fresher "all" cache entry —
    // previously each sport had its own cache key, so one user browsing all
    // sports and another viewing NFL only triggered two separate upstream
    // fetches for overlapping data inside the same 5-minute window.
    const gamesCacheKey = `games:${sport}`;
    const masterCacheKey = "games:all";
    // Per-sport and event-filtered requests can be served from the fresher
    // "all" cache instead of spending separate upstream quota. Direct
    // per-sport cache entries remain the fallback for when only "all" is
    // stale but a per-sport entry is fresh (rare), and vice versa.
    if (gamesCacheKey !== masterCacheKey) {
      const masterCached = await getCached(masterCacheKey);
      if (masterCached) {
        const masterData = masterCached.payload as { games: NormalizedGame[]; using_mock: boolean };
        let masterGames = masterData.games || [];
        if (sport !== "all") {
          // Cached games store the LockMart sport key (nfl, nba, ...), so
          // filter on it directly
          masterGames = masterGames.filter((g) => g.sport_key === sport);
        }
        if (eventFilter) {
          masterGames = masterGames.filter((g) => g.event_id === eventFilter);
        }
        return new Response(
          JSON.stringify({ games: masterGames, using_mock: false, cached: true }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Check cache first
    const cached = await getCached(gamesCacheKey);
    if (cached) {
      const cachedData = cached.payload as { games: NormalizedGame[]; using_mock: boolean };
      let games = cachedData.games || [];
      if (eventFilter) {
        games = games.filter((g) => g.event_id === eventFilter);
      }
      return new Response(
        JSON.stringify({ games, using_mock: false, cached: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Cache miss — fetch from The Odds API. A temporary provider outage
    // serves the previous cache payload marked stale rather than showing
    // nothing (previously any outage produced an empty games list with no
    // indication data was old).
    const allGames: NormalizedGame[] = [];
    let fetchFailures = 0;

    for (const sportKey of sportsToFetch) {
      try {
        const oddsUrl = `${ODDS_API_BASE}/sports/${sportKey}/odds/?apiKey=${apiKey}&regions=us&markets=spreads,h2h,totals&oddsFormat=american`;
        const response = await fetch(oddsUrl);

        if (!response.ok) {
          console.error(`Failed to fetch odds for ${sportKey}: ${response.status}`);
          fetchFailures++;
          continue;
        }

        const events = (await response.json()) as OddsApiEvent[];
        for (const event of events) {
          allGames.push(extractOdds(event));
        }
      } catch (err) {
        console.error(`Error fetching ${sportKey}:`, err);
        fetchFailures++;
      }
    }

    // Provider outage / total failure: fall back to the last cached payload
    if (allGames.length === 0 && fetchFailures > 0) {
      const stale = await getStaleCached(gamesCacheKey);
      if (stale) {
        const staleData = stale.payload as { games: NormalizedGame[]; using_mock: boolean };
        let staleGames = staleData.games || [];
        if (eventFilter) {
          staleGames = staleGames.filter((g) => g.event_id === eventFilter);
        }
        return new Response(
          JSON.stringify({ games: staleGames, using_mock: false, cached: true, stale: true, stale_age_minutes: Math.round((Date.now() - new Date(stale.fetched_at).getTime()) / 60000) }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    allGames.sort((a, b) => new Date(a.commence_time).getTime() - new Date(b.commence_time).getTime());

    // Persist to the games table (upsert on event id; never overwrites scores,
    // never moves a started game's time, never blanks valid odds)
    const sb = getSupabaseClient();
    if (sb && allGames.length > 0) {
      const { error: syncErr } = await sb.rpc("sync_games_from_api", { p_games: allGames });
      if (syncErr) console.error("sync_games_from_api failed:", syncErr);
    }

    // Save to cache
    await setCached(gamesCacheKey, { games: allGames, using_mock: false });

    const filteredGames = eventFilter
      ? allGames.filter((g) => g.event_id === eventFilter)
      : allGames;

    return new Response(
      JSON.stringify({ games: filteredGames, using_mock: false }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error).message, games: [], using_mock: true }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
