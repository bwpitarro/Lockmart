import { useEffect, useState } from 'react';
import { Layers, Lock, Check, X, AlertCircle, Calendar } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useParlay } from '@/contexts/ParlayContext';
import type { Parlay, ParlayLeg } from '@/types';
import { formatDateTime } from '@/lib/utils';

interface ParlayWithLegs extends Parlay {
  legs: ParlayLeg[];
}

export default function ParlaysPage() {
  const { profile } = useAuth();
  const { openBuilder, basket } = useParlay();
  const [parlays, setParlays] = useState<ParlayWithLegs[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadParlays() {
      if (!profile) return;
      const { data: parlaysData } = await supabase
        .from('parlays')
        .select('*')
        .eq('user_id', profile.user_id)
        .order('submitted_at', { ascending: false });

      const parlaysList = (parlaysData as Parlay[]) || [];
      const result: ParlayWithLegs[] = [];

      for (const parlay of parlaysList) {
        const { data: legsData } = await supabase
          .from('parlay_legs')
          .select('*')
          .eq('parlay_id', parlay.id);
        result.push({ ...parlay, legs: (legsData as ParlayLeg[]) || [] });
      }

      setParlays(result);
      setLoading(false);
    }
    loadParlays();
  }, [profile]);

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <Layers className="text-gold-400" size={32} />
            <h1 className="font-display font-black text-4xl text-white">MY PARLAYS</h1>
          </div>
          <p className="text-ink-300">Combine picks across multiple games into one parlay for bigger payouts.</p>
        </div>
        {basket.length > 0 && (
          <button
            onClick={openBuilder}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all"
          >
            <Layers size={16} />
            BASKET ({basket.length})
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-40 rounded-xl bg-ink-800 animate-pulse" />
          ))}
        </div>
      ) : parlays.length === 0 ? (
        <div className="p-12 rounded-2xl bg-ink-800 border border-ink-700 text-center">
          <Layers size={48} className="text-ink-500 mx-auto mb-4" />
          <p className="text-ink-400 text-lg mb-2">No parlays yet.</p>
          <p className="text-ink-500 text-sm mb-6">
            Browse games, add picks to your parlay basket, then submit them together for a bigger payout.
          </p>
          <Link
            to="/games"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all"
          >
            BROWSE GAMES
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {parlays.map((parlay) => {
            const wins = parlay.legs.filter((l) => l.result === 'win').length;
            const losses = parlay.legs.filter((l) => l.result === 'loss').length;
            const pushes = parlay.legs.filter((l) => l.result === 'push').length;
            const pending = parlay.legs.filter((l) => l.result === 'pending').length;

            return (
              <div key={parlay.id} className="p-5 rounded-2xl bg-gradient-card border border-ink-700">
                {/* Parlay header */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <span className={`px-3 py-1 rounded-md text-xs font-bold ${
                      parlay.status === 'win' ? 'bg-success-500/20 text-success-500' :
                      parlay.status === 'loss' ? 'bg-error-500/20 text-error-500' :
                      parlay.status === 'push' ? 'bg-warning-500/20 text-warning-500' :
                      'bg-ink-700 text-ink-400'
                    }`}>
                      {parlay.status === 'pending' ? 'PENDING' : parlay.status.toUpperCase()}
                    </span>
                    <span className="text-sm text-ink-400 flex items-center gap-1">
                      <Calendar size={14} />
                      {formatDateTime(parlay.submitted_at)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-xs text-ink-400 font-semibold">ODDS</div>
                      <div className="font-display font-black text-gradient-gold">{parlay.calculated_odds}</div>
                    </div>
                  </div>
                </div>

                {/* Legs */}
                <div className="space-y-2">
                  {parlay.legs.map((leg, i) => (
                    <div key={leg.id} className="flex items-center justify-between p-3 rounded-lg bg-ink-800/50 border border-ink-700/50">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <span className="w-5 h-5 rounded bg-gold-400/20 text-gold-400 text-xs font-bold flex items-center justify-center flex-shrink-0">
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-white text-sm truncate">
                            {leg.selection}
                            {leg.line && <span className="text-gold-400 ml-1">{leg.line}</span>}
                          </div>
                          <div className="text-xs text-ink-400 truncate">
                            {leg.market} — {leg.away_team} vs {leg.home_team}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                        <span className="text-sm font-bold text-gold-400">{leg.odds || 'Even'}</span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                          leg.result === 'win' ? 'bg-success-500/20 text-success-500' :
                          leg.result === 'loss' ? 'bg-error-500/20 text-error-500' :
                          leg.result === 'push' ? 'bg-warning-500/20 text-warning-500' :
                          'bg-ink-700 text-ink-400'
                        }`}>
                          {leg.result === 'win' ? <><Check size={10} className="inline" /> WIN</> :
                           leg.result === 'loss' ? <><X size={10} className="inline" /> LOSS</> :
                           leg.result === 'push' ? 'PUSH' : 'PENDING'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Leg summary */}
                <div className="mt-3 pt-3 border-t border-ink-700 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <span className="text-ink-400">{parlay.total_legs} legs</span>
                    {wins > 0 && <span className="text-success-500 font-semibold">{wins}W</span>}
                    {losses > 0 && <span className="text-error-500 font-semibold">{losses}L</span>}
                    {pushes > 0 && <span className="text-warning-500 font-semibold">{pushes}P</span>}
                    {pending > 0 && <span className="text-ink-400 font-semibold">{pending} pending</span>}
                  </div>
                  <div className="flex items-center gap-1 text-ink-500">
                    <Lock size={12} />
                    <span>Parlay</span>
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
