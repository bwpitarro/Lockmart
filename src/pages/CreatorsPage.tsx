import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Search, Filter, Flame, Unlock, Info } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatRecord, formatWinPct, formatCurrency } from '@/lib/utils';

interface CreatorRow {
  user_id: string;
  username: string;
  display_name: string | null;
  sports_specialties: string[] | null;
  is_verified: boolean;
  graded_picks: number;
  wins: number;
  losses: number;
  pushes: number;
  win_pct: number | null;
  unlocks_earned: number;
  subscription_price: number | string;
  subscription_bio: string | null;
  last_graded_at: string | null;
}

type SortKey = 'win_pct' | 'units' | 'picks' | 'price_low' | 'price_high' | 'unlocks' | 'recent' | 'consistent';

const SPORTS = [
  { key: 'all', label: 'All Sports' },
  { key: 'nfl', label: 'NFL' },
  { key: 'ncaa', label: 'NCAA' },
  { key: 'nba', label: 'NBA' },
  { key: 'mlb', label: 'MLB' },
  { key: 'nhl', label: 'NHL' },
];

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'recent', label: 'Recently active' },
  { key: 'win_pct', label: 'Best win % (5+ graded)' },
  { key: 'consistent', label: 'Most consistently active' },
  { key: 'picks', label: 'Most graded picks' },
  { key: 'unlocks', label: 'Most unlocked' },
  { key: 'price_low', label: 'Price: low to high' },
  { key: 'price_high', label: 'Price: high to low' },
];

const SPORT_LABELS: Record<string, string> = {
  nfl: 'NFL', ncaa: 'NCAA', nba: 'NBA', mlb: 'MLB', nhl: 'NHL',
};

function daysSince(iso: string | null): number {
  if (!iso) return 9999;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

export default function CreatorsPage() {
  const [creators, setCreators] = useState<CreatorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sportFilter, setSportFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('recent');
  const [showCriteria, setShowCriteria] = useState(false);

  useEffect(() => {
    async function load() {
      const { data, error: rpcError } = await supabase.rpc('get_creator_directory');
      if (rpcError) {
        setLoadError('Could not load creators. Please refresh to try again.');
      }
      setCreators((data as unknown as CreatorRow[]) || []);
      setLoading(false);
    }
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = creators.filter((c) => {
      if (sportFilter !== 'all') {
        const specialties = (c.sports_specialties || []).map((s) => s.toLowerCase());
        const coversSport = specialties.length === 0 || specialties.includes(sportFilter);
        if (!coversSport) return false;
      }
      if (!q) return true;
      return (
        c.username.toLowerCase().includes(q) ||
        (c.display_name || '').toLowerCase().includes(q) ||
        (c.subscription_bio || '').toLowerCase().includes(q) ||
        (c.sports_specialties || []).some((s) => s.toLowerCase().includes(q))
      );
    });

    const recent = (c: CreatorRow) => -daysSince(c.last_graded_at);
    const consistent = (c: CreatorRow) => {
      // Transparent proxy: graded volume with a recency floor, so creators who
      // went quiet months ago do not outrank currently active ones.
      const d = daysSince(c.last_graded_at);
      const recencyFloor = d <= 7 ? 3 : d <= 14 ? 2 : d <= 30 ? 1 : 0;
      return c.graded_picks * recencyFloor;
    };

    const sorted = [...list];
    switch (sortKey) {
      case 'recent': sorted.sort((a, b) => recent(b) - recent(a)); break;
      case 'consistent': sorted.sort((a, b) => consistent(b) - consistent(a)); break;
      case 'win_pct': sorted.sort((a, b) => {
        const aOk = a.graded_picks >= 5 && a.win_pct !== null;
        const bOk = b.graded_picks >= 5 && b.win_pct !== null;
        if (aOk && bOk) return (b.win_pct ?? 0) - (a.win_pct ?? 0);
        if (aOk) return -1;
        if (bOk) return 1;
        return b.graded_picks - a.graded_picks;
      }); break;
      case 'picks': sorted.sort((a, b) => b.graded_picks - a.graded_picks); break;
      case 'unlocks': sorted.sort((a, b) => Number(b.unlocks_earned) - Number(a.unlocks_earned)); break;
      case 'price_low': sorted.sort((a, b) => Number(a.subscription_price) - Number(b.subscription_price)); break;
      case 'price_high': sorted.sort((a, b) => Number(b.subscription_price) - Number(a.subscription_price)); break;
    }
    return sorted;
  }, [creators, searchQuery, sportFilter, sortKey]);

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
      <div className="flex flex-wrap gap-3 mb-4 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-semibold text-ink-400 mb-1">SEARCH</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, bio, or sport..."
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
        <button
          onClick={() => setShowCriteria((v) => !v)}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            showCriteria ? 'bg-gradient-gold text-ink-950' : 'bg-ink-800 border border-ink-700 text-ink-300 hover:text-white'
          }`}
        >
          <Info size={14} /> HOW SORTING WORKS
        </button>
      </div>

      {showCriteria && (
        <div className="mb-6 p-4 rounded-xl bg-ink-900/60 border border-ink-700 text-xs text-ink-400 space-y-1.5">
          <p className="font-bold text-white text-sm mb-1">HOW CREATOR DISCOVERY WORKS</p>
          <p><span className="text-gold-400 font-semibold">Search</span> matches usernames, display names, promo bios, and listed sports — the same text you see on each card.</p>
          <p><span className="text-gold-400 font-semibold">Sport filter</span> shows creators who list that sport as a specialty, plus creators who don't list any specialty (they may still cover it).</p>
          <p><span className="text-gold-400 font-semibold">Recently active</span> sorts by when a creator last had a pick officially graded.</p>
          <p><span className="text-gold-400 font-semibold">Consistently active</span> sorts by graded pick volume weighted by how recent that activity is. The exact formula is: graded picks × (3 if active this week, 2 if this fortnight, 1 if this month, 0 otherwise).</p>
          <p><span className="text-gold-400 font-semibold">Best win %</span> requires at least 5 graded picks; creators below that threshold are sorted by volume instead, so tiny samples don't top the list.</p>
          <p className="text-ink-500">These are the only factors used — there is no hidden ranking, paid placement, or promotion. All records come from officially graded picks. Past results never guarantee future results.</p>
        </div>
      )}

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
          {filtered.map((c) => {
            const lastActiveDays = daysSince(c.last_graded_at);
            const activityLabel = lastActiveDays <= 1 ? 'Active today'
              : lastActiveDays <= 7 ? `Last graded pick ${lastActiveDays}d ago`
              : lastActiveDays <= 30 ? `Last graded pick ${lastActiveDays}d ago`
              : 'No recent graded picks';
            return (
              <Link
                key={c.username}
                to={`/profile/${c.username}`}
                className="group p-5 rounded-2xl bg-gradient-card border border-ink-700 hover:border-gold-400/40 transition-all duration-300"
              >
                <div className="flex items-start gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-gold flex items-center justify-center font-display font-black text-2xl text-ink-950 overflow-hidden flex-shrink-0">
                    {c.username.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display font-bold text-lg text-white group-hover:text-gold-400 transition-colors">
                        @{c.username}
                      </span>
                      {c.is_verified && <span className="text-[10px] font-bold text-gold-400 uppercase">Verified</span>}
                      {c.sports_specialties && c.sports_specialties.length > 0 && (
                        <span className="text-[10px] font-semibold text-ink-400 uppercase tracking-wider">
                          {c.sports_specialties.map((s) => SPORT_LABELS[s.toLowerCase()] || s).join(' · ')}
                        </span>
                      )}
                    </div>
                    {c.subscription_bio && (
                      <p className="text-xs text-ink-400 mt-0.5 line-clamp-1">{c.subscription_bio}</p>
                    )}
                    <div className="flex items-center gap-4 mt-2 text-sm">
                      <span className="font-display font-bold text-white">
                        {formatRecord({ wins: c.wins, losses: c.losses, pushes: c.pushes, total: c.graded_picks, winPercentage: c.win_pct ?? 0 })}
                      </span>
                      <span className="text-gold-400 font-semibold">
                        {c.win_pct !== null ? formatWinPct(c.win_pct) : '—'}
                      </span>
                      <span className="flex items-center gap-1 text-ink-400 text-xs">
                        <Unlock size={12} /> {Number(c.unlocks_earned)} unlocked
                      </span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="text-[10px] font-semibold text-ink-500 uppercase tracking-wider">Subs from</div>
                    <div className="font-display font-black text-lg text-gradient-gold">
                      {formatCurrency(Number(c.subscription_price))}/mo
                    </div>
                    <div className="text-[10px] text-ink-500 mt-0.5">{c.graded_picks} graded picks</div>
                    <div className="flex items-center justify-end gap-1 text-[10px] mt-1">
                      {lastActiveDays <= 7 ? (
                        <><Flame size={10} className="text-success-500" /><span className="text-success-500 font-semibold">{activityLabel}</span></>
                      ) : (
                        <span className="text-ink-500">{activityLabel}</span>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
