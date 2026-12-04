import { useEffect, useState } from 'react';
import { TrendingUp, Eye, Users, Link2, Loader2, DollarSign } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { formatRecord, formatWinPct, formatCurrency } from '@/lib/utils';

interface CreatorSummary {
  all_time: { wins: number; losses: number; pushes: number; graded: number; pending: number };
  last_30_days: { wins: number; losses: number; pushes: number; graded: number };
  subscribers: number;
  earnings: {
    unlock_earnings_total: number;
    unlock_earnings_30d: number;
    unlock_count_30d: number;
    subscription_earnings_total: number;
    subscription_earnings_30d: number;
  };
  share_links: { total_links: number; active_links: number; clicks_30d: number; signups_30d: number };
  audience: { followers: number };
}

export default function CreatorPerformanceSummary() {
  const { profile } = useAuth();
  const [summary, setSummary] = useState<CreatorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      const { data, error: rpcError } = await supabase.rpc('get_creator_performance_summary');
      if (rpcError) {
        setError('Could not load your performance summary. Please refresh to try again.');
      } else if (data) {
        setSummary(data as unknown as CreatorSummary);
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

  if (error || !summary) {
    return (
      <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
        <h3 className="font-display font-bold text-white mb-2">CREATOR PERFORMANCE</h3>
        <p className="text-sm text-error-500">{error || 'No summary available.'}</p>
      </div>
    );
  }

  const allTime = {
    wins: summary.all_time.wins,
    losses: summary.all_time.losses,
    pushes: summary.all_time.pushes,
    total: summary.all_time.graded,
    winPercentage: summary.all_time.wins + summary.all_time.losses > 0
      ? (summary.all_time.wins / (summary.all_time.wins + summary.all_time.losses)) * 100
      : 0,
  };
  const last30 = {
    wins: summary.last_30_days.wins,
    losses: summary.last_30_days.losses,
    pushes: summary.last_30_days.pushes,
    total: summary.last_30_days.graded,
    winPercentage: summary.last_30_days.wins + summary.last_30_days.losses > 0
      ? (summary.last_30_days.wins / (summary.last_30_days.wins + summary.last_30_days.losses)) * 100
      : 0,
  };

  return (
    <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
      <div className="flex items-center gap-2 mb-4">
        <TrendingUp size={18} className="text-gold-400" />
        <h3 className="font-display font-bold text-white">CREATOR PERFORMANCE</h3>
      </div>
      <p className="text-xs text-ink-500 mb-4">
        Built from your verified graded record, real unlock earnings, and actual subscription fees. Updated live.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
        <div className="p-3 rounded-lg bg-ink-800/50">
          <div className="text-xs text-ink-400 uppercase mb-0.5">All-time record</div>
          <div className="font-display font-black text-lg text-white">{formatRecord(allTime)}</div>
          <div className="text-xs text-gold-400">{formatWinPct(allTime.winPercentage)} · {summary.all_time.graded} graded</div>
        </div>
        <div className="p-3 rounded-lg bg-ink-800/50">
          <div className="text-xs text-ink-400 uppercase mb-0.5">Last 30 days</div>
          <div className="font-display font-black text-lg text-white">
            {last30.total > 0 ? formatRecord(last30) : '—'}
          </div>
          <div className="text-xs text-ink-400">{last30.total > 0 ? `${formatWinPct(last30.winPercentage)} win` : 'No graded picks yet'}</div>
        </div>
        <div className="p-3 rounded-lg bg-ink-800/50">
          <div className="text-xs text-ink-400 uppercase mb-0.5 flex items-center gap-1"><Users size={11} /> Audience</div>
          <div className="font-display font-black text-lg text-white">{summary.subscribers}</div>
          <div className="text-xs text-ink-400">subscribers · {summary.audience.followers} followers</div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
        <div className="p-3 rounded-lg bg-ink-800/50">
          <div className="text-xs text-ink-400 uppercase mb-0.5 flex items-center gap-1"><Eye size={11} /> Unlock earnings</div>
          <div className="font-display font-black text-lg text-gradient-gold">{formatCurrency(Number(summary.earnings.unlock_earnings_total))}</div>
          <div className="text-xs text-ink-400">{formatCurrency(Number(summary.earnings.unlock_earnings_30d))} in last 30 days</div>
        </div>
        <div className="p-3 rounded-lg bg-ink-800/50">
          <div className="text-xs text-ink-400 uppercase mb-0.5 flex items-center gap-1"><DollarSign size={11} /> Subscription earnings</div>
          <div className="font-display font-black text-lg text-gradient-gold">{formatCurrency(Number(summary.earnings.subscription_earnings_total))}</div>
          <div className="text-xs text-ink-400">{formatCurrency(Number(summary.earnings.subscription_earnings_30d))} in last 30 days</div>
        </div>
        <div className="p-3 rounded-lg bg-ink-800/50">
          <div className="text-xs text-ink-400 uppercase mb-0.5 flex items-center gap-1"><Link2 size={11} /> Share links (30d)</div>
          <div className="font-display font-black text-lg text-white">{summary.share_links.clicks_30d}</div>
          <div className="text-xs text-ink-400">clicks · {summary.share_links.signups_30d} signups</div>
        </div>
      </div>

      <p className="text-xs text-ink-500">
        Every unlock earned you $0.50. Subscriptions pay you 80% of net after Stripe fees. Figures include the
        {summary.all_time.pending > 0 ? ` ${summary.all_time.pending} pending pick${summary.all_time.pending !== 1 ? 's' : ''} awaiting results` : ' verified results only'}.
      </p>
    </div>
  );
}
