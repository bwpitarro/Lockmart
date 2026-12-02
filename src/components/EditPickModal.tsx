import { useState, useEffect, useMemo } from 'react';
import { X, AlertCircle, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Pick, Game } from '@/types';

interface EditPickModalProps {
  pick: Pick;
  game?: Game | null;
  onClose: () => void;
  onSaved: () => void;
}

interface SelectionOption {
  label: string;
  value: string;
  line: string;
  odds: string;
}

const marketKeyMap: Record<string, string> = {
  Spread: 'spread',
  Moneyline: 'moneyline',
  Total: 'total',
  'Anytime TD': 'props',
};

export default function EditPickModal({ pick, game: gameProp, onClose, onSaved }: EditPickModalProps) {
  const [game, setGame] = useState<Game | null>(gameProp || null);
  const [market, setMarket] = useState(pick.market);
  const [selection, setSelection] = useState(pick.selection);
  const [line, setLine] = useState(pick.line);
  const [odds, setOdds] = useState(pick.odds);
  const [units, setUnits] = useState(pick.units || 1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [gameLoading, setGameLoading] = useState(!gameProp);

  useEffect(() => {
    if (gameProp) {
      setGame(gameProp);
      setGameLoading(false);
      return;
    }
    let cancelled = false;
    async function fetchGame() {
      const { data } = await supabase
        .from('games')
        .select('*')
        .eq('id', pick.game_id)
        .maybeSingle();
      if (!cancelled) {
        setGame((data as Game) || null);
        setGameLoading(false);
      }
    }
    fetchGame();
    return () => { cancelled = true; };
  }, [gameProp, pick.game_id]);

  const availableMarkets = useMemo(() => {
    const markets = ['Spread', 'Moneyline', 'Total'];
    if (game?.sport_key === 'nfl') markets.push('Anytime TD');
    return markets;
  }, [game]);

  const selectionOptions = useMemo<SelectionOption[]>(() => {
    if (!game) return [];
    const key = marketKeyMap[market];
    if (key === 'spread') {
      return [
        { label: game.away_team, value: game.away_team, line: game.spread_away?.point || '', odds: game.spread_away?.price || '' },
        { label: game.home_team, value: game.home_team, line: game.spread_home?.point || '', odds: game.spread_home?.price || '' },
      ];
    }
    if (key === 'moneyline') {
      return [
        { label: game.away_team, value: game.away_team, line: '', odds: game.moneyline_away?.price || '' },
        { label: game.home_team, value: game.home_team, line: '', odds: game.moneyline_home?.price || '' },
      ];
    }
    if (key === 'total') {
      return [
        { label: 'Over', value: 'Over', line: game.total_over?.point || '', odds: game.total_over?.price || '' },
        { label: 'Under', value: 'Under', line: game.total_under?.point || '', odds: game.total_under?.price || '' },
      ];
    }
    return [];
  }, [game, market]);

  const currentOptionKey = `${selection}|${line}`;

  function handleMarketChange(newMarket: string) {
    setMarket(newMarket);
    const key = marketKeyMap[newMarket];
    if (key === 'props') {
      setSelection('');
      setLine('');
      setOdds('');
      return;
    }
    if (!game) return;
    const opts = buildOptionsForMarket(newMarket, game);
    if (opts.length > 0) {
      const first = opts[0];
      setSelection(first.value);
      setLine(first.line);
      setOdds(first.odds);
    } else {
      setSelection('');
      setLine('');
      setOdds('');
    }
  }

  function handleSelectionChange(value: string) {
    const opt = selectionOptions.find((o) => o.value === value);
    if (opt) {
      setSelection(opt.value);
      setLine(opt.line);
      setOdds(opt.odds);
    }
  }

  const isPropsMarket = marketKeyMap[market] === 'props';

  async function handleSave() {
    if (!selection.trim()) {
      setError('Selection cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');

    const { error: updateError } = await supabase
      .from('picks')
      .update({
        market: market.trim(),
        selection: selection.trim(),
        line: line.trim(),
        odds: odds.trim(),
        units,
      })
      .eq('id', pick.id);

    setSaving(false);

    if (updateError) {
      if (
        updateError.message.includes('PICK_IMMUTABLE') ||
        updateError.message.includes('row-level security') ||
        updateError.code === '42501'
      ) {
        setError('This pick can no longer be edited. Picks lock at game start and stay locked.');
      } else {
        setError('Could not save your changes. Please try again.');
      }
      return;
    }

    onSaved();
  }

  if (gameLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
        <div className="w-full max-w-md rounded-2xl bg-gradient-card border border-ink-700 shadow-2xl p-8 flex items-center justify-center gap-3">
          <Loader2 size={20} className="text-gold-400 animate-spin" />
          <span className="text-ink-400 text-sm">Loading game data...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-gradient-card border border-ink-700 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b border-ink-700">
          <h2 className="font-display font-black text-xl text-white">EDIT PICK</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-white transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <span className="text-xs font-bold text-gold-400">{pick.sport_name}</span>
            <div className="font-display font-bold text-white mt-1">
              {pick.away_team} vs {pick.home_team}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1.5">Market</label>
            <select
              value={market}
              onChange={(e) => handleMarketChange(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
            >
              {availableMarkets.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1.5">Selection</label>
            {isPropsMarket ? (
              <input
                type="text"
                value={selection}
                onChange={(e) => setSelection(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
                placeholder="Player name"
              />
            ) : (
              <select
                value={selectionOptions.some((o) => `${o.value}|${o.line}` === currentOptionKey) ? selection : ''}
                onChange={(e) => handleSelectionChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
              >
                {selectionOptions.map((o, i) => (
                  <option key={`${o.value}-${i}`} value={o.value}>
                    {o.label}{o.line ? ` ${o.line}` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1.5">Line</label>
              <input
                type="text"
                value={line}
                onChange={(e) => setLine(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
                placeholder="e.g. -3.5"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1.5">Odds</label>
              <input
                type="text"
                value={odds}
                onChange={(e) => setOdds(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
                placeholder="e.g. -110"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1.5">Confidence (1-5 units)</label>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((u) => (
                <button
                  key={u}
                  onClick={() => setUnits(u)}
                  className={`flex-1 py-2 rounded-lg font-display font-bold text-sm transition-all duration-150 ${
                    units === u
                      ? 'bg-gradient-gold text-ink-950'
                      : 'bg-ink-800 border border-ink-700 text-ink-300 hover:text-white'
                  }`}
                >
                  {u}u
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-error-500/10 border border-error-500/20">
              <AlertCircle size={16} className="text-error-500 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-error-500">{error}</p>
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              onClick={onClose}
              className="flex-1 py-3 rounded-xl bg-ink-800 border border-ink-700 text-ink-200 font-semibold text-sm hover:bg-ink-700 transition-all"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function buildOptionsForMarket(market: string, game: Game): SelectionOption[] {
  const key = marketKeyMap[market];
  if (key === 'spread') {
    return [
      { label: game.away_team, value: game.away_team, line: game.spread_away?.point || '', odds: game.spread_away?.price || '' },
      { label: game.home_team, value: game.home_team, line: game.spread_home?.point || '', odds: game.spread_home?.price || '' },
    ];
  }
  if (key === 'moneyline') {
    return [
      { label: game.away_team, value: game.away_team, line: '', odds: game.moneyline_away?.price || '' },
      { label: game.home_team, value: game.home_team, line: '', odds: game.moneyline_home?.price || '' },
    ];
  }
  if (key === 'total') {
    return [
      { label: 'Over', value: 'Over', line: game.total_over?.point || '', odds: game.total_over?.price || '' },
      { label: 'Under', value: 'Under', line: game.total_under?.point || '', odds: game.total_under?.price || '' },
    ];
  }
  return [];
}
