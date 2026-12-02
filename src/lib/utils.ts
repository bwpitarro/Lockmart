import type { Pick, PickRecord, LeaderboardEntry, Parlay, ParlayLeg } from '@/types';

const PARLAY_RESULT_MAP: Record<string, string> = {
  'win': 'WIN',
  'loss': 'LOSS',
  'push': 'PUSH',
  'pending': 'pending',
};

export function parlayAsPick(parlay: Parlay, legs: ParlayLeg[]): Pick {
  const firstLeg = legs[0];
  const multiSport = parlay.sport_keys.length > 1;
  return {
    id: parlay.id,
    user_id: parlay.user_id,
    username: parlay.username,
    sport_key: parlay.sport_keys[0] || '',
    sport_name: multiSport ? 'Multi-Sport' : (firstLeg?.sport_name || ''),
    game_id: '',
    event_id: '',
    away_team: firstLeg?.away_team || '',
    home_team: firstLeg?.home_team || '',
    market: 'Parlay',
    selection: `${parlay.total_legs}-Leg Parlay`,
    line: '',
    odds: parlay.calculated_odds,
    result: PARLAY_RESULT_MAP[parlay.status] || 'pending',
    season: parlay.season,
    week: parlay.week,
    submitted_at: parlay.submitted_at,
    locked: parlay.locked,
    copy_status: '',
    share_url: parlay.share_url,
    units: 1,
  };
}

export function calculateRecord(picks: Pick[]): PickRecord {
  const wins = picks.filter((p) => p.result === 'WIN').length;
  const losses = picks.filter((p) => p.result === 'LOSS').length;
  const pushes = picks.filter((p) => p.result === 'PUSH').length;
  const total = picks.filter((p) => p.result !== 'pending').length;
  // Pushes do not count in the win/loss denominator
  const decided = wins + losses;
  const winPercentage = decided > 0 ? (wins / decided) * 100 : 0;
  return { wins, losses, pushes, total, winPercentage };
}

export function formatRecord(record: PickRecord): string {
  return `${record.wins}-${record.losses}${record.pushes > 0 ? `-${record.pushes}` : ''}`;
}

export function formatWinPct(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

export function calculateStreak(picks: Pick[]): { streak: number; type: string } {
  const graded = picks
    .filter((p) => p.result === 'WIN' || p.result === 'LOSS')
    .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime());

  if (graded.length === 0) return { streak: 0, type: 'none' };

  const firstResult = graded[0].result;
  let count = 0;
  for (const pick of graded) {
    if (pick.result === firstResult) {
      count++;
    } else {
      break;
    }
  }
  return { streak: count, type: firstResult === 'WIN' ? 'W' : 'L' };
}

function parseAmericanOdds(odds: string): number | null {
  if (!odds) return null;
  const trimmed = odds.trim().replace(/\s/g, '');
  const match = trimmed.match(/^([+-]?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  return parseFloat(match[1]);
}

function calculateUnitsForPick(pick: Pick): number {
  const pickUnits = pick.units || 1;
  const odds = parseAmericanOdds(pick.odds);
  if (odds === null) {
    if (pick.result === 'WIN') return pickUnits;
    if (pick.result === 'LOSS') return -pickUnits;
    return 0;
  }
  if (pick.result === 'WIN') {
    return (odds > 0 ? odds / 100 : 100 / Math.abs(odds)) * pickUnits;
  }
  if (pick.result === 'LOSS') {
    return (odds > 0 ? -1 : -(100 / Math.abs(odds))) * pickUnits;
  }
  return 0;
}

export function calculateUnits(picks: Pick[]): number {
  return picks.reduce((sum, p) => sum + calculateUnitsForPick(p), 0);
}

export function formatUnits(units: number): string {
  const sign = units > 0 ? '+' : '';
  return `${sign}${units.toFixed(1)}`;
}

// Volume bonus rewards handicappers who place more picks.
// Uses a diminishing-returns curve: the first picks add the most bonus,
// then it tapers off so someone with 50 picks isn't infinitely ahead
// of someone with 20. The bonus is scaled to units so it's meaningful
// but doesn't overshadow actual betting performance.
const VOLUME_BONUS_CAP = 15; // max bonus a high-volume capper can earn

export function calculateVolumeBonus(totalPicks: number): number {
  if (totalPicks <= 0) return 0;
  return VOLUME_BONUS_CAP * (1 - Math.exp(-totalPicks / 20));
}

export function buildLeaderboard(picks: Pick[]): LeaderboardEntry[] {
  const userMap = new Map<string, Pick[]>();
  for (const pick of picks) {
    const existing = userMap.get(pick.username) || [];
    existing.push(pick);
    userMap.set(pick.username, existing);
  }

  const entries: LeaderboardEntry[] = [];
  for (const [username, userPicks] of userMap) {
    const record = calculateRecord(userPicks);
    const streak = calculateStreak(userPicks);
    const units = calculateUnits(userPicks);
    const volumeBonus = calculateVolumeBonus(record.total);
    entries.push({
      username,
      wins: record.wins,
      losses: record.losses,
      pushes: record.pushes,
      total: record.total,
      winPercentage: record.winPercentage,
      units,
      volumeBonus,
      score: units + volumeBonus,
      streak: streak.streak,
      streakType: streak.type,
    });
  }

  return entries.sort((a, b) => b.score - a.score || b.units - a.units || b.winPercentage - a.winPercentage || b.wins - a.wins);
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(amount);
}

export function formatCurrencyShort(amount: number): string {
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function calculateAge(dob: string): number {
  const birth = new Date(dob);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

export function formatDateTime(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

export function nextWednesdayRefresh(from: Date = new Date()): string {
  const cst = new Date(from.toLocaleString('en-US', { timeZone: 'America/Chicago' }));
  const day = cst.getDay();
  const hours = cst.getHours();
  const minutes = cst.getMinutes();

  let daysUntilWed: number;
  if (day === 3 && (hours < 5 || (hours === 5 && minutes === 0))) {
    daysUntilWed = 0;
  } else {
    daysUntilWed = (3 - day + 7) % 7;
    if (daysUntilWed === 0) daysUntilWed = 7;
  }

  const result = new Date(cst);
  result.setDate(result.getDate() + daysUntilWed);
  result.setHours(5, 0, 0, 0);
  return result.toISOString();
}
