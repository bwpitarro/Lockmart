import { useEffect, useState, useMemo, useCallback } from 'react';
import { Lock, Pencil, AlertCircle, Unlock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Pick } from '@/types';
import { calculateRecord, formatRecord } from '@/lib/utils';
import EditPickModal from '@/components/EditPickModal';

export default function MyPicksPage() {
  const { profile } = useAuth();
  const [picks, setPicks] = useState<Pick[]>([]);
  const [unlockedPickIds, setUnlockedPickIds] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [selectedSport, setSelectedSport] = useState('all');
  const [selectedSeason, setSelectedSeason] = useState('all');
  const [selectedWeek, setSelectedWeek] = useState<number | 'all'>('all');
  const [editingPick, setEditingPick] = useState<Pick | null>(null);

  const loadPicks = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from('picks')
      .select('*')
      .eq('user_id', profile.user_id)
      .order('submitted_at', { ascending: false });
    const picksData = (data as Pick[]) || [];
    setPicks(picksData);

    if (picksData.length > 0) {
      const pickIds = picksData.map((p) => p.id);
      const { data: unlocks } = await supabase
        .from('unlocked_picks')
        .select('pick_id')
        .in('pick_id', pickIds);
      const unlockMap = new Map<string, number>();
      for (const u of (unlocks as { pick_id: string }[]) || []) {
        if (u.pick_id) {
          unlockMap.set(u.pick_id, (unlockMap.get(u.pick_id) || 0) + 1);
        }
      }
      setUnlockedPickIds(unlockMap);
    }

    setLoading(false);
  }, [profile]);

  useEffect(() => {
    loadPicks();
  }, [loadPicks]);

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

  const weeklyRecord = calculateRecord(filteredPicks);

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="h-8 w-48 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="h-32 rounded-2xl bg-ink-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display font-black text-4xl text-white mb-2">🔒 MY PICKS</h1>
        <p className="text-ink-300">All picks you've submitted. You can edit a pick until someone unlocks it.</p>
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
        <div className="mb-3 flex items-center justify-between">
          <div className="font-display font-bold text-lg text-white">
            {selectedSeason !== 'all' ? `${selectedSeason} ` : ''}
            {selectedSport !== 'all' ? `${selectedSport.toUpperCase()} ` : ''}
            WEEK {selectedWeek}
          </div>
          <div className="text-sm text-gold-400 font-bold">Record: {formatRecord(weeklyRecord)}</div>
        </div>
      )}

      {filteredPicks.length === 0 ? (
        <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
          <p className="text-ink-400">You haven't submitted any picks yet.</p>
          <p className="text-ink-500 text-sm mt-1">Head to Games to lock in your first pick.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredPicks.map((pick) => {
            const hasUnlocks = unlockedPickIds.has(pick.id);
            const gameStarted = pick.game_commence_time ? new Date(pick.game_commence_time).getTime() <= Date.now() : false;
            const canEdit = !hasUnlocks && !pick.locked && !gameStarted && pick.result === 'pending';
            return (
              <div key={pick.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/20 transition-all">
                <div className="flex items-center justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-gold-400">{pick.sport_name}</span>
                      <span className="text-xs text-ink-500">W{pick.week}</span>
                      {pick.locked && <span className="text-xs text-ink-500">🔒 Locked</span>}
                      {hasUnlocks && (
                        <span className="flex items-center gap-1 text-xs text-gold-400 font-bold">
                          <Unlock size={10} />
                          {unlockedPickIds.get(pick.id) || 0} unlock{(unlockedPickIds.get(pick.id) || 0) !== 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-white text-sm">
                      {pick.away_team} vs {pick.home_team}
                    </div>
                    <div className="text-xs text-ink-400 mt-0.5">
                      {pick.market} — {pick.selection} {pick.line} ({pick.odds})
                      {pick.units && pick.units > 1 && <span className="ml-2 text-gold-400 font-bold">{pick.units}u</span>}
                    </div>
                    <div className="text-xs text-ink-500 mt-0.5">
                      Submitted: {new Date(pick.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <span className={`text-xs font-bold px-2.5 py-1 rounded ${
                      pick.result === 'WIN' ? 'bg-success-500/20 text-success-500' :
                      pick.result === 'LOSS' ? 'bg-error-500/20 text-error-500' :
                      pick.result === 'PUSH' ? 'bg-warning-500/20 text-warning-500' :
                      'bg-ink-700 text-ink-400'
                    }`}>
                      {pick.result === 'pending' ? 'PENDING' : pick.result}
                    </span>
                    {canEdit ? (
                      <button
                        onClick={() => setEditingPick(pick)}
                        className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300 transition-colors"
                      >
                        <Pencil size={12} />
                        Edit
                      </button>
                    ) : hasUnlocks ? (
                      <span className="text-xs text-ink-500 flex items-center gap-1">
                        <Lock size={10} />
                        No edits
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingPick && (
        <EditPickModal
          pick={editingPick}
          onClose={() => setEditingPick(null)}
          onSaved={() => {
            setEditingPick(null);
            loadPicks();
          }}
        />
      )}
    </div>
  );
}
