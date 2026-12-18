import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Unlock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Pick } from '@/types';

interface UnlockedPick {
  id: string;
  user_id: string;
  pick_id: string;
  unlocked_at: string;
}

export default function MyUnlockedPicksPage() {
  const { profile } = useAuth();
  const [unlockedPicks, setUnlockedPicks] = useState<UnlockedPick[]>([]);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSport, setSelectedSport] = useState('all');
  const [selectedSeason, setSelectedSeason] = useState('all');
  const [selectedWeek, setSelectedWeek] = useState<number | 'all'>('all');

  useEffect(() => {
    async function loadData() {
      if (!profile) return;
      const { data: unlocked } = await supabase
        .from('unlocked_picks')
        .select('*')
        .eq('user_id', profile.user_id);

      const unlockedList = (unlocked as UnlockedPick[]) || [];
      setUnlockedPicks(unlockedList);

      if (unlockedList.length > 0) {
        const pickIds = unlockedList.map((u) => u.pick_id);
        const { data: picksData } = await supabase
          .from('picks')
          .select('*')
          .in('id', pickIds);
        setPicks((picksData as Pick[]) || []);
      }
      setLoading(false);
    }
    loadData();
  }, [profile]);

  const seasons = useMemo(() => [...new Set(picks.map((p) => p.season.toString()))].sort().reverse(), [picks]);
  const weeks = useMemo(() => {
    const filtered = picks.filter((p) =>
      (selectedSport === 'all' || p.sport_key === selectedSport) &&
      (selectedSeason === 'all' || p.season.toString() === selectedSeason)
    );
    return [...new Set(filtered.map((p) => p.week))].sort((a, b) => b - a);
  }, [picks, selectedSport, selectedSeason]);

  const filteredPicks = useMemo(() => {
    return picks.filter((p) => {
      if (selectedSport !== 'all' && p.sport_key !== selectedSport) return false;
      if (selectedSeason !== 'all' && p.season.toString() !== selectedSeason) return false;
      if (selectedWeek !== 'all' && p.week !== selectedWeek) return false;
      return true;
    });
  }, [picks, selectedSport, selectedSeason, selectedWeek]);

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="h-8 w-64 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="h-32 rounded-2xl bg-ink-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display font-black text-4xl text-white mb-2">🔓 MY UNLOCKED PICKS</h1>
        <p className="text-ink-300">Picks you've unlocked from other LockMart handicappers. These cannot be reshared through LockMart.</p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4">
        <select value={selectedSport} onChange={(e) => setSelectedSport(e.target.value)} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
          <option value="all">All Sports</option>
          <option value="nfl">NFL</option>
          <option value="ncaa">NCAA</option>
          <option value="nba">NBA</option>
          <option value="mlb">MLB</option>
          <option value="nhl">NHL</option>
        </select>
        <select value={selectedSeason} onChange={(e) => { setSelectedSeason(e.target.value); setSelectedWeek('all'); }} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
          <option value="all">All Seasons</option>
          {seasons.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={selectedWeek} onChange={(e) => setSelectedWeek(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
          <option value="all">All Weeks</option>
          {weeks.map((w) => <option key={w} value={w}>Week {w}</option>)}
        </select>
      </div>

      {/* Week header */}
      {selectedWeek !== 'all' && (
        <div className="mb-3">
          <div className="font-display font-bold text-lg text-white">
            {selectedSeason !== 'all' ? `${selectedSeason} ` : ''}
            {selectedSport !== 'all' ? `${selectedSport.toUpperCase()} ` : ''}
            WEEK {selectedWeek}
          </div>
        </div>
      )}

      {filteredPicks.length === 0 ? (
        <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
          <Unlock size={32} className="text-ink-500 mx-auto mb-3" />
          <p className="text-ink-400">You haven't unlocked any picks yet.</p>
          <p className="text-ink-500 text-sm mt-1">Browse creators with real graded records and unlock your first pick.</p>
          <Link to="/creators" className="inline-block mt-4 px-6 py-2.5 rounded-lg bg-gradient-gold text-ink-950 text-sm font-display font-bold hover:shadow-gold transition-all">BROWSE CREATORS</Link>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredPicks.map((pick) => {
            const unlockInfo = unlockedPicks.find((u) => u.pick_id === pick.id);
            return (
              <div key={pick.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/20 transition-all">
                <div className="flex items-center justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-gold-400">{pick.sport_name}</span>
                      <span className="text-xs text-ink-500">W{pick.week}</span>
                    </div>
                    <div className="font-semibold text-white text-sm">
                      {pick.away_team} vs {pick.home_team}
                    </div>
                    <div className="text-xs text-ink-400 mt-1">
                      <span className="text-gold-400 font-semibold">@{pick.username}</span> — {pick.market}: {pick.selection} {pick.line} ({pick.odds})
                    </div>
                    {unlockInfo && (
                      <div className="text-xs text-ink-500 mt-0.5">
                        Unlocked: {new Date(unlockInfo.unlocked_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className={`text-xs font-bold px-2.5 py-1 rounded ${
                      pick.result === 'WIN' ? 'bg-success-500/20 text-success-500' :
                      pick.result === 'LOSS' ? 'bg-error-500/20 text-error-500' :
                      pick.result === 'PUSH' ? 'bg-warning-500/20 text-warning-500' :
                      'bg-ink-700 text-ink-400'
                    }`}>
                      {pick.result === 'pending' ? 'PENDING' : pick.result}
                    </span>
                    <span className="text-xs text-ink-500 flex items-center gap-1">
                      <Lock size={10} />
                      No reshare
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
