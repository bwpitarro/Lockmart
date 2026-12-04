import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, Flame, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Pick } from '@/types';
import { buildLeaderboard, formatRecord, formatWinPct, formatUnits } from '@/lib/utils';

export default function LeaderboardPage() {
  const [picks, setPicks] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(true);
  const [sportFilter, setSportFilter] = useState('all');
  const [seasonFilter, setSeasonFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    async function loadPicks() {
      const { data } = await supabase.from('picks').select('*');
      setPicks((data as Pick[]) || []);
      setLoading(false);
    }
    loadPicks();
  }, []);

  const filtered = picks.filter((p) => {
    if (sportFilter !== 'all' && p.sport_key !== sportFilter) return false;
    if (seasonFilter !== 'all' && p.season.toString() !== seasonFilter) return false;
    return true;
  });

  const leaderboard = buildLeaderboard(filtered).filter((entry) =>
    entry.username.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const seasons = [...new Set(picks.map((p) => p.season.toString()))].sort().reverse();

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
            {seasons.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Leaderboard table */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-ink-800 animate-pulse" />
          ))}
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
              </div>
              <div className="col-span-3 md:col-span-2">
                <span className="font-display font-bold text-white text-sm md:text-base">
                  {formatRecord({ wins: entry.wins, losses: entry.losses, pushes: entry.pushes, total: entry.total, winPercentage: entry.winPercentage })}
                </span>
              </div>
              <div className="col-span-3 md:col-span-1">
                <span className="font-bold text-gold-400">{formatWinPct(entry.winPercentage)}</span>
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
                <span className="block text-[10px] text-ink-500 font-normal">+{entry.volumeBonus.toFixed(1)} vol bonus</span>
              </div>
              <div className="hidden md:block col-span-1">
                <span className="text-ink-300">{entry.total}</span>
              </div>
              <div className="hidden md:flex col-span-1 items-center gap-1">
                {entry.streak > 0 && entry.streakType === 'W' && (
                  <span className="flex items-center gap-1 text-success-500 font-bold">
                    <Flame size={14} />
                    {entry.streak}W
                  </span>
                )}
                {entry.streak > 0 && entry.streakType === 'L' && (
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
