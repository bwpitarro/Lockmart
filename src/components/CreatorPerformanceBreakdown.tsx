import { useEffect, useState } from 'react';
import { Loader2, BarChart3, Clock, Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';

interface SportRow { sport: string; wins: number; losses: number; pushes: number; graded: number; win_pct: number | null }
interface MarketRow { market: string; wins: number; losses: number; pushes: number; graded: number; win_pct: number | null }
interface RecentRow { result: string; sport: string; matchup: string; market: string; graded_at: string }
interface Windows { last_30d: { graded: number; wins: number; losses: number; pushes: number }; prior_30d: { graded: number; wins: number; losses: number; pushes: number } }
interface Breakdown {
  by_sport: SportRow[];
  by_market: MarketRow[];
  recent_graded: RecentRow[];
  monthly_windows: Windows;
  unlocks_30d: number;
  unlocks_prior_30d: number;
  earnings: { unlock_total: number; unlock_30d: number; subscription_total: number; subscription_30d: number };
  subscribers: number;
  pending_picks: number;
}

function sampleNote(n: number): string {
  if (n >= 30) return '';
  if (n >= 10) return 'Small sample — treat with caution';
  return 'Very small sample — not meaningful yet';
}

type PerfRow = SportRow & MarketRow;

function RecordTable({ title, rows }: { title: string; rows: SportRow[] | MarketRow[] }) {
  if (!rows.length) return null;
  const perfRows = rows as PerfRow[];
  return (
    <div>
      <h4 className="text-xs font-bold text-ink-400 uppercase mb-2">{title}</h4>
      <div className="space-y-1.5">
        {perfRows.map((r) => (
          <div key={r.sport || r.market} className="flex items-center justify-between px-3 py-2 rounded-lg bg-ink-800/50">
            <span className="text-sm text-white font-semibold capitalize">{(r.sport || r.market || '—').replaceAll('_', ' ')}</span>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-ink-400">
                {r.wins}W-{r.losses}L{r.pushes > 0 ? `-${r.pushes}P` : ''}
              </span>
              <span className="text-gold-400 font-bold w-14 text-right">
                {r.win_pct !== null ? `${r.win_pct}%` : '—'}
              </span>
              <span className={`w-32 text-right ${r.graded < 10 ? 'text-warning-500' : 'text-ink-500'}`}>
                {r.graded} graded{r.graded < 10 ? ' · small sample' : ''}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CreatorPerformanceBreakdown() {
  const [data, setData] = useState<Breakdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      const { data: result, error: rpcError } = await supabase.rpc('get_creator_performance_breakdown');
      if (rpcError) {
        setError('Could not load your performance breakdown. Please refresh to try again.');
      } else if (result) {
        setData(result as unknown as Breakdown);
      }
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
        <div className="py-6 text-center"><Loader2 size={20} className="animate-spin mx-auto text-gold-400" /></div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
        <p className="text-sm text-error-500">{error || 'No breakdown available.'}</p>
      </div>
    );
  }

  const w = data.monthly_windows;
  const unlockDelta = Number(data.unlocks_30d) - Number(data.unlocks_prior_30d);

  return (
    <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
      <div className="flex items-center gap-2 mb-1">
        <BarChart3 size={18} className="text-gold-400" />
        <h3 className="font-display font-bold text-white">PERFORMANCE BREAKDOWN</h3>
      </div>
      <p className="text-xs text-ink-500 mb-4">
        Your verified graded record only. Pending picks, voids, and ungraded picks are never counted as wins or losses.
      </p>

      <div className="space-y-5">
        <RecordTable title="RECORD BY SPORT" rows={data.by_sport} />
        <RecordTable title="RECORD BY PICK TYPE" rows={data.by_market} />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <h4 className="text-xs font-bold text-ink-400 uppercase mb-2">TREND — LAST 30 DAYS vs PRIOR 30</h4>
            <div className="px-3 py-2 rounded-lg bg-ink-800/50 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Graded picks</span>
                <span className="text-white font-bold">{w.last_30d.graded} <span className="text-ink-500 font-normal">vs {w.prior_30d.graded} prior</span></span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Wins</span>
                <span className="text-success-500 font-bold">{w.last_30d.wins} <span className="text-ink-500 font-normal">vs {w.prior_30d.wins} prior</span></span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Pick unlocks</span>
                <span className="text-white font-bold">
                  {Number(data.unlocks_30d)} <span className="text-ink-500 font-normal">vs {Number(data.unlocks_prior_30d)} prior</span>
                  {unlockDelta !== 0 && (
                    <span className={unlockDelta > 0 ? 'text-success-500' : 'text-error-500'}>
                      {' '}({unlockDelta > 0 ? '+' : ''}{unlockDelta})
                    </span>
                  )}
                </span>
              </div>
              {w.last_30d.graded < 10 && (
                <p className="text-[11px] text-warning-500">Fewer than 10 graded picks in this window — the trend is not a reliable signal.</p>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-ink-400 uppercase mb-2">EARNINGS BY CATEGORY (ACTUAL)</h4>
            <div className="px-3 py-2 rounded-lg bg-ink-800/50 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400 flex items-center gap-1"><Lock size={11} /> Pick unlocks (all time)</span>
                <span className="text-gradient-gold font-bold">{formatCurrency(Number(data.earnings.unlock_total))}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Unlocks last 30d</span>
                <span className="text-white font-bold">{formatCurrency(Number(data.earnings.unlock_30d))}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Subscription share (all time)</span>
                <span className="text-gradient-gold font-bold">{formatCurrency(Number(data.earnings.subscription_total))}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Subscription share last 30d</span>
                <span className="text-white font-bold">{formatCurrency(Number(data.earnings.subscription_30d))}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Active subscribers</span>
                <span className="text-white font-bold">{data.subscribers}</span>
              </div>
            </div>
          </div>
        </div>

        {data.recent_graded.length > 0 && (
          <div>
            <h4 className="text-xs font-bold text-ink-400 uppercase mb-2 flex items-center gap-1"><Clock size={11} /> RECENT GRADED RESULTS</h4>
            <div className="space-y-1">
              {data.recent_graded.map((r, i) => (
                <div key={i} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-ink-800/40 text-xs">
                  <span className="text-ink-300">{r.matchup || '—'}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-ink-500 capitalize">{(r.market || '').replaceAll('_', ' ')}</span>
                    <span className={`font-bold ${r.result === 'WIN' ? 'text-success-500' : r.result === 'LOSS' ? 'text-error-500' : 'text-warning-500'}`}>{r.result}</span>
                    <span className="text-ink-500">{r.graded_at ? new Date(r.graded_at).toLocaleDateString() : ''}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="text-[11px] text-ink-500">
          These figures come only from your own graded picks and actual earnings ledger rows. Past results do not guarantee
          future outcomes. {data.pending_picks > 0 ? `${data.pending_picks} pick${data.pending_picks !== 1 ? 's are' : ' is'} still awaiting results.` : 'No picks are awaiting results.'}
        </p>
      </div>
    </div>
  );
}
