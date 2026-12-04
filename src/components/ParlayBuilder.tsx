import { useState } from 'react';
import { X, Trash2, Lock, Loader2, AlertCircle, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useParlay } from '@/contexts/ParlayContext';
import { calculateParlayOdds } from '@/lib/parlayUtils';
import type { ParlayBasketLeg } from '@/types';

export default function ParlayBuilder() {
  const { basket, isBuilderOpen, removeFromBasket, clearBasket, closeBuilder } = useParlay();
  const { profile, session } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const parlayOdds = calculateParlayOdds(basket);

  async function handleSubmitParlay() {
    if (!session || basket.length < 2) return;
    setSubmitting(true);
    setError('');

    try {
      const sportKeys = [...new Set(basket.map((l) => l.sport_key))];
      const season = basket[0]?.game_date ? new Date(basket[0].game_date).getFullYear() : 2026;
      const week = basket[0]?.game_date ? getWeekFromDate(basket[0].game_date) : 1;

      const { data: parlay, error: parlayErr } = await supabase
        .from('parlays')
        .insert({
          user_id: session.user.id,
          username: profile?.username || 'Unknown',
          status: 'pending',
          total_legs: basket.length,
          calculated_odds: parlayOdds,
          sport_keys: sportKeys,
          season,
          week,
          share_url: '',
          locked: false,
        })
        .select()
        .single();

      if (parlayErr || !parlay) {
        setError('Could not create the parlay. Please try again.');
        setSubmitting(false);
        return;
      }

      const legs = basket.map((leg) => ({
        parlay_id: parlay.id,
        user_id: session.user.id,
        game_id: leg.game_id,
        event_id: leg.event_id,
        sport_key: leg.sport_key,
        sport_name: leg.sport_name,
        away_team: leg.away_team,
        home_team: leg.home_team,
        market: leg.market,
        selection: leg.selection,
        line: leg.line,
        odds: leg.odds,
        result: 'pending',
        game_date: leg.game_date,
        game_time: leg.game_time,
      }));

      const { error: legsErr } = await supabase.from('parlay_legs').insert(legs);

      if (legsErr) {
        setError('Parlay created but saving its legs failed. Your picks are safe on My Parlays — refresh to check them.');
        setSubmitting(false);
        return;
      }

      setSuccess(true);
      setSubmitting(false);
      clearBasket();

      setTimeout(() => {
        setSuccess(false);
        closeBuilder();
      }, 2000);
    } catch {
      setError('Failed to submit parlay. Please try again.');
      setSubmitting(false);
    }
  }

  function getWeekFromDate(dateStr: string): number {
    const date = new Date(dateStr);
    const start = new Date(date.getFullYear(), 0, 1);
    const diff = (date.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
    return Math.ceil((diff + start.getDay() + 1) / 7);
  }

  if (!isBuilderOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm animate-fade-in"
        onClick={closeBuilder}
      />

      {/* Drawer */}
      <div className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-md bg-ink-900 border-l border-ink-700 flex flex-col animate-slide-in-right">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-ink-700 flex-shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display font-black text-xl text-white">PARLAY BUILDER</h2>
            <span className="px-2 py-0.5 rounded-full bg-gold-400/20 text-gold-400 text-xs font-bold">
              {basket.length} {basket.length === 1 ? 'LEG' : 'LEGS'}
            </span>
          </div>
          <button onClick={closeBuilder} className="text-ink-400 hover:text-white transition-colors">
            <X size={22} />
          </button>
        </div>

        {success ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center">
              <div className="w-16 h-16 rounded-full bg-success-500/20 flex items-center justify-center mx-auto mb-4">
                <Check size={32} className="text-success-500" />
              </div>
              <h3 className="font-display font-black text-2xl text-white mb-2">PARLAY LOCKED!</h3>
              <p className="text-ink-400 text-sm">Your parlay has been submitted.</p>
            </div>
          </div>
        ) : basket.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center">
              <p className="text-ink-400 mb-2">Your parlay basket is empty.</p>
              <p className="text-ink-500 text-sm">
                Browse games and tap "Add to Parlay" on any pick to start building.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Legs list */}
            <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-4 space-y-3">
              {basket.map((leg, i) => (
                <LegCard key={i} leg={leg} index={i} onRemove={() => removeFromBasket(i)} />
              ))}

              {basket.length < 2 && (
                <div className="p-3 rounded-xl bg-warning-500/10 border border-warning-500/20 flex items-center gap-2">
                  <AlertCircle size={16} className="text-warning-500 flex-shrink-0" />
                  <p className="text-xs text-warning-500">
                    A parlay needs at least 2 legs. Add one more pick from another game.
                  </p>
                </div>
              )}
            </div>

            {/* Odds summary + submit */}
            <div className="flex-shrink-0 border-t border-ink-700 p-4 space-y-3">
              {error && (
                <div className="p-3 rounded-lg bg-error-500/10 border border-error-500/20 flex items-start gap-2">
                  <AlertCircle size={16} className="text-error-500 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-error-500">{error}</p>
                </div>
              )}

              <div className="p-3 rounded-lg bg-ink-800 border border-ink-700">
                <div className="text-xs text-ink-400 font-semibold uppercase mb-1">Parlay Odds</div>
                <div className="font-display font-black text-2xl text-gradient-gold">{parlayOdds}</div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={clearBasket}
                  disabled={submitting}
                  className="px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-ink-300 font-semibold text-sm hover:text-white transition-all disabled:opacity-50"
                >
                  Clear
                </button>
                <button
                  onClick={handleSubmitParlay}
                  disabled={submitting || basket.length < 2}
                  className="flex-1 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <><Loader2 size={18} className="animate-spin" /> SUBMITTING...</>
                  ) : (
                    <><Lock size={18} /> LOCK PARLAY</>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

function LegCard({ leg, index, onRemove }: { leg: ParlayBasketLeg; index: number; onRemove: () => void }) {
  return (
    <div className="p-3 rounded-xl bg-gradient-card border border-ink-700 group">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="w-5 h-5 rounded bg-gold-400/20 text-gold-400 text-xs font-bold flex items-center justify-center flex-shrink-0">
              {index + 1}
            </span>
            <span className="text-xs font-bold text-gold-400">{leg.sport_name}</span>
          </div>
          <div className="text-xs text-ink-400 mb-1.5">{leg.away_team} vs {leg.home_team}</div>
          <div className="font-display font-bold text-white text-sm">
            {leg.selection}
            {leg.line && <span className="text-gold-400 ml-1">{leg.line}</span>}
          </div>
          <div className="text-xs text-ink-400 mt-0.5">
            {leg.market} — {leg.odds || 'Even'}
          </div>
        </div>
        <button
          onClick={onRemove}
          className="text-ink-500 hover:text-error-500 transition-colors flex-shrink-0 mt-1"
        >
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  );
}
