import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Search, Filter, Flame, Unlock, TrendingUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatRecord, formatWinPct, formatCurrency } from '@/lib/utils';

interface CreatorRow {
  username: string;
  subscription_price: number | string;
  subscription_bio: string | null;
  avatar_url: string | null;
  is_verified: boolean;
  wins: number;
  losses: number;
  pushes: number;
  total: number;
  win_pct: number;
  units: number;
  streak: number;
  streak_type: string;
  unlocks_earned: number;
}

type SortKey = 'win_pct' | 'units' | 'picks' | 'price_low' | 'price_high' | 'unlocks';

const SPORTS = [
  { key: 'all', label: 'All Sports' },
  { key: 'nfl', label: 'NFL' },
  { key: 'ncaa', label: 'NCAA' },
  { key: 'nba', label: 'NBA' },
  { key: 'mlb', label: 'MLB' },
  { key: 'nhl', label: 'NHL' },
];

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'win_pct', label: 'Best win %' },
  { key: 'units', label: 'Most units' },
  { key: 'picks', label: 'Most picks' },
  { key: 'unlocks', label: 'Most unlocked' },
  { key: 'price_low', label: 'Price: low to high' },
  { key: 'price_high', label: 'Price: high to low' },
];

export default function CreatorsPage() {
  const [creators, setCreators] = useState<CreatorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sportFilter, setSportFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('win_pct');

  useEffect(() => {
    async function load() {
      // Records come from the same server-side aggregation the leaderboard uses;
      // creator extras are joined client-side from the profiles list.
      const [lbRes, profilesRes] = await Promise.all([
        supabase.rpc('get_leaderboard', { p_sport: sportFilter, p_season: null, p_min_picks: 0 }),
        supabase
          .from('profiles')
          .select('user_id, username, avatar_url, is_verified, is_creator_enabled, subscription_price, subscription_bio'),
      ]);
      if (lbRes.error) {
        setLoadError('Could not load creators. Please refresh to try again.');
      }
      const rows = (lbRes.data as (LeaderboardRow & { unlocks_earned?: number })[]) || [];
      const profileList = (profilesRes.data as ProfileRow[]) || [];
      const byUsername = new Map(profileList.map((p) => [p.username, p]));
      setCreators(
        rows
          .map((e) => {
            const p = byUsername.get(e.username);
            return {
              username: e.username,
              subscription_price: p?.subscription_price ?? 0,
              subscription_bio: p?.subscription_bio ?? null,
              avatar_url: p?.avatar_url ?? null,
              is_verified: p?.is_verified ?? false,
              wins: e.wins,
              losses: e.losses,
              pushes: e.pushes,
              total: e.total,
              win_pct: e.win_pct,
              units: e.units,
              streak: e.streak,
              streak_type: e.streak_type,
              unlocks_earned: e.unlocks_earned ?? 0,
            };
          })
          .filter((c) => c.is_verified || true) // creators and non-creators both sell picks; keep all, mark creators
      );
      setLoading(false);
    }
    load();
  }, [sportFilter]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = creators.filter((c) => !q || c.username.toLowerCase().includes(q));
    const sorted = [...list];
    switch (sortKey) {
      case 'win_pct': sorted.sort((a, b) => b.win_pct - a.win_pct); break;
      case 'units': sorted.sort((a, b) => b.units - a.units); break;
      case 'picks': sorted.sort((a, b) => b.total - a.total); break;
      case 'unlocks': sorted.sort((a, b) => b.unlocks_earned - a.unlocks_earned); break;
      case 'price_low': sorted.sort((a, b) => Number(a.subscription_price) - Number(b.subscription_price)); break;
      case 'price_high': sorted.sort((a, b) => Number(b.subscription_price) - Number(a.subscription_price)); break;
    }
    return sorted;
  }, [creators, searchQuery, sortKey]);

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Users className="text-gold-400" size={32} />
          <h1 className="font-display font-black text-4xl text-white">CREATORS</h1>
        </div>
        <p className="text-ink-300">
          Every handicapper on LockMart, with their real graded record. Unlock individual picks with credits or subscribe for full access.
        </p>
      </div>

      {/* Search + filters */}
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
            {SPORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink-400 mb-1">SORT BY</label>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="px-4 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-24 rounded-xl bg-ink-800 animate-pulse" />)}
        </div>
      ) : loadError ? (
        <div className="text-center py-20">
          <p className="text-error-500 text-lg">{loadError}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20">
          <Filter className="mx-auto text-ink-500 mb-3" size={32} />
          <p className="text-ink-400 text-lg">No creators found{searchQuery ? ` for "${searchQuery}"` : ' with these filters'}.</p>
          <p className="text-ink-500 text-sm mt-2">Try clearing your search or choosing another sport.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((c) => (
            <Link
              key={c.username}
              to={`/profile/${c.username}`}
              className="group p-5 rounded-2xl bg-gradient-card border border-ink-700 hover:border-gold-400/40 transition-all duration-300"
            >
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-gold flex items-center justify-center font-display font-black text-2xl text-ink-950 overflow-hidden flex-shrink-0">
                  {c.avatar_url ? (
                    <img src={c.avatar_url} alt={c.username} className="w-full h-full object-cover" />
                  ) : (
                    c.username.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display font-bold text-lg text-white group-hover:text-gold-400 transition-colors">
                      @{c.username}
                    </span>
                    {c.streak > 0 && c.streak_type === 'W' && (
                      <span className="flex items-center gap-1 text-xs font-bold text-success-500">
                        <Flame size={12} /> {c.streak}W streak
                      </span>
                    )}
                  </div>
                  {c.subscription_bio && (
                    <p className="text-xs text-ink-400 mt-0.5 line-clamp-1">{c.subscription_bio}</p>
                  )}
                  <div className="flex items-center gap-4 mt-2 text-sm">
                    <span className="font-display font-bold text-white">
                      {formatRecord({ wins: c.wins, losses: c.losses, pushes: c.pushes, total: c.total, winPercentage: c.win_pct })}
                    </span>
                    <span className="text-gold-400 font-semibold">{formatWinPct(c.win_pct)}</span>
                    <span className="flex items-center gap-1 text-ink-400 text-xs">
                      <Unlock size={12} /> {c.unlocks_earned} unlocked
                    </span>
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className="text-[10px] font-semibold text-ink-500 uppercase tracking-wider">Subs from</div>
                  <div className="font-display font-black text-lg text-gradient-gold">
                    {formatCurrency(Number(c.subscription_price))}/mo
                  </div>
                  <div className="text-[10px] text-ink-500 mt-0.5">{c.total} graded picks</div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

interface LeaderboardRow {
  username: string;
  wins: number;
  losses: number;
  pushes: number;
  total: number;
  win_pct: number;
  units: number;
  streak: number;
  streak_type: string;
}

interface ProfileRow {
  username: string;
  avatar_url: string | null;
  is_verified: boolean;
  is_creator_enabled: boolean;
  subscription_price: number | string;
  subscription_bio: string | null;
}
