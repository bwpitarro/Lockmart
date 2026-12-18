import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, Flame, Search, Filter } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';
import { formatRecord, formatWinPct, formatUnits, formatCurrency } from '@/lib/utils';

interface LeaderboardRow {
  username: string;
  wins: number;
  losses: number;
  pushes: number;
  total: number;
  win_pct: number;
  units: number;
  volume_bonus: number;
  score: number;
  streak: number;
  streak_type: string;
}

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardRow[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [seasons, setSeasons] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sportFilter, setSportFilter] = useState('all');
  const [seasonFilter, setSeasonFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [winPctFilter, setWinPctFilter] = useState('all');
  const [gradedFilter, setGradedFilter] = useState('all');
  const [pricingFilter, setPricingFilter] = useState('all');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    async function loadLeaderboard() {
      // Server-side aggregation via get_leaderboard — the page no longer
      // downloads the entire picks table to compute records in the browser.
      const [lbRes, profilesRes, seasonsRes] = await Promise.all([
        supabase.rpc('get_leaderboard', {
          p_sport: sportFilter,
          p_season: seasonFilter === 'all' ? null : Number(seasonFilter),
          p_min_picks: 0,
        }),
        supabase.from('profiles').select('user_id, username, is_creator_enabled, subscription_price'),
        supabase.rpc('get_pick_seasons'),
      ]);
      if (lbRes.error) {
        setLoadError('Could not load the leaderboard. Please refresh to try again.');
      }
      setEntries((lbRes.data as LeaderboardRow[]) || []);
      setProfiles((profilesRes.data as Profile[]) || []);
      setSeasons(((seasonsRes.data as { season: number }[]) || []).map((s) => String(s.season)));
      setLoading(false);
    }
    loadLeaderboard();
  }, [sportFilter, seasonFilter]);

  const filtered = entries.filter((e) => {
    if (winPctFilter !== 'all') {
      const min = Number(winPctFilter);
      return e.win_pct >= min && e.total >= 5;
    }
    return true;
  });

  const profileByUsername = new Map(profiles.map((p) => [p.username, p]));

  const leaderboard = filtered
    .filter((entry) => entry.username.toLowerCase().includes(searchQuery.toLowerCase()))
    .filter((entry) => {
      if (gradedFilter === 'all') return true;
      if (gradedFilter === 'creators') {
        const p = profileByUsername.get(entry.username);
        return !!p?.is_creator_enabled;
      }
      if (gradedFilter === '25plus') return entry.total >= 25;
      if (gradedFilter === '50plus') return entry.total >= 50;
      return true;
    })
    .filter((entry) => {
      if (pricingFilter === 'all') return true;
      const p = profileByUsername.get(entry.username);
      if (!p?.is_creator_enabled) return false;
      const price = Number(p.subscription_price);
      if (pricingFilter === 'under10') return price < 10;
      if (pricingFilter === '10to20') return price >= 10 && price <= 20;
      if (pricingFilter === 'over20') return price > 20;
      return true;
    });
  const seasonsList = seasons;

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Trophy className="text-gold-400" size={32} />
          <h1 className="font-display font-black text-4xl text-white">LEADERBOARD</h1>
        </div>
        <p className="text-ink-300">See who really knows ball. Rankings are based on a composite score that rewards both betting performance (units) and volume (more picks = bigger bonus).</p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-6 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-semibold text-ink-400 mb-1">SEARCH</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by username..."
              className="w-full pl-9 pr-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink-400 mb-1">SPORT</label>
          <select
            value={sportFilter}
            onChange={(e) => setSportFilter(e.target.value)}
            className="px-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
          >
            <option value="all">All Sports</option>
            <option value="nfl">NFL</option>
            <option value="ncaa">NCAA</option>
            <option value="nba">NBA</option>
            <option value="mlb">MLB</option>
            <option value="nhl">NHL</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink-400 mb-1">SEASON</label>
          <select
            value={seasonFilter}
            onChange={(e) => setSeasonFilter(e.target.value)}
            className="px-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
          >
            <option value="all">All Seasons</option>
            {seasonsList.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <button
          onClick={() => setShowFilters((v) => !v)}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            showFilters || winPctFilter !== 'all' || gradedFilter !== 'all' || pricingFilter !== 'all'
              ? 'bg-gradient-gold text-ink-950'
              : 'bg-ink-800 border border-ink-700 text-ink-300 hover:text-white'
          }`}
        >
          <Filter size={14} />
          MORE FILTERS
        </button>
      </div>

      {showFilters && (
        <div className="flex flex-wrap gap-3 mb-6 items-end p-4 rounded-xl bg-ink-900/60 border border-ink-700">
          <div>
            <label className="block text-xs font-semibold text-ink-400 mb-1">WIN %</label>
            <select
              value={winPctFilter}
              onChange={(e) => setWinPctFilter(e.target.value)}
              className="px-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
            >
              <option value="all">Any</option>
              <option value="50">50%+ (5+ picks)</option>
              <option value="60">60%+ (5+ picks)</option>
              <option value="70">70%+ (5+ picks)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-400 mb-1">GRADED PICKS</label>
            <select
              value={gradedFilter}
              onChange={(e) => setGradedFilter(e.target.value)}
              className="px-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
            >
              <option value="all">Everyone</option>
              <option value="creators">Creators only</option>
              <option value="25plus">25+ graded picks</option>
              <option value="50plus">50+ graded picks</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-400 mb-1">SUBSCRIPTION PRICE</label>
            <select
              value={pricingFilter}
              onChange={(e) => setPricingFilter(e.target.value)}
              className="px-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
            >
              <option value="all">Any</option>
              <option value="under10">Under $10/mo</option>
              <option value="10to20">$10–$20/mo</option>
              <option value="over20">Over $20/mo</option>
            </select>
          </div>
        </div>
      )}

      {/* Leaderboard table */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-ink-800 animate-pulse" />
          ))}
        </div>
      ) : loadError ? (
        <div className="text-center py-20">
          <p className="text-error-500 text-lg">{loadError}</p>
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-ink-400 text-lg">No picks found for these filters.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Header row */}
          <div className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 text-xs font-bold text-ink-400 uppercase tracking-wider">
            <div className="col-span-1">Rank</div>
            <div className="col-span-3">Username</div>
            <div className="col-span-2">Record</div>
            <div className="col-span-1">Win %</div>
            <div className="col-span-1">Units</div>
            <div className="col-span-2">Score</div>
            <div className="col-span-1">Picks</div>
            <div className="col-span-1">Streak</div>
          </div>
          {leaderboard.map((entry, i) => (
            <Link
              key={entry.username}
              to={`/profile/${entry.username}`}
              className="grid grid-cols-12 gap-4 items-center px-4 py-3 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all duration-200 group"
            >
              <div className="col-span-2 md:col-span-1">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center font-display font-black ${
                  i === 0 ? 'bg-gradient-gold text-ink-950' :
                  i === 1 ? 'bg-ink-700 text-gold-400' :
                  i === 2 ? 'bg-ink-700 text-gold-400' :
                  'bg-ink-800 text-ink-400'
                }`}>
                  #{i + 1}
                </div>
              </div>
              <div className="col-span-4 md:col-span-3">
                <span className="font-display font-bold text-white group-hover:text-gold-400 transition-colors">
                  @{entry.username}
                </span>
                {profileByUsername.get(entry.username)?.is_creator_enabled && (
                  <span className="ml-2 text-[10px] font-bold text-gold-400 uppercase tracking-wider">
                    {formatCurrency(Number(profileByUsername.get(entry.username)?.subscription_price || 0))}/mo
                  </span>
                )}
              </div>
              <div className="col-span-3 md:col-span-2">
                <span className="font-display font-bold text-white text-sm md:text-base">
                  {formatRecord({ wins: entry.wins, losses: entry.losses, pushes: entry.pushes, total: entry.total, winPercentage: entry.win_pct })}
                </span>
              </div>
              <div className="col-span-3 md:col-span-1">
                <span className="font-bold text-gold-400">{formatWinPct(entry.win_pct)}</span>
                <span className="block text-[10px] text-ink-500 font-normal">{entry.total} graded</span>
              </div>
              <div className="hidden md:block col-span-1">
                <span className={`font-display font-bold text-sm md:text-base ${entry.units > 0 ? 'text-success-500' : entry.units < 0 ? 'text-error-500' : 'text-ink-300'}`}>
                  {formatUnits(entry.units)}u
                </span>
              </div>
              <div className="hidden md:block col-span-2">
                <span className="font-display font-black text-base text-gold-400">
                  {formatUnits(entry.score)}
                </span>
                <span className="block text-[10px] text-ink-500 font-normal">+{entry.volume_bonus.toFixed(1)} vol bonus</span>
              </div>
              <div className="hidden md:block col-span-1">
                <span className="text-ink-300">{entry.total}</span>
              </div>
              <div className="hidden md:flex col-span-1 items-center gap-1">
                {entry.streak > 0 && entry.streak_type === 'W' && (
                  <span className="flex items-center gap-1 text-success-500 font-bold">
                    <Flame size={14} />
                    {entry.streak}W
                  </span>
                )}
                {entry.streak > 0 && entry.streak_type === 'L' && (
                  <span className="text-error-500 font-bold">{entry.streak}L</span>
                )}
                {entry.streak === 0 && <span className="text-ink-500">—</span>}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
