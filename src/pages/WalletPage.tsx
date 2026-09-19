import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet, CreditCard, DollarSign, TrendingUp, ArrowRight, Eye, Lock, ChevronDown, ChevronUp, Sparkles, Coins, Infinity as InfinityIcon } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { CreatorEarning, Transaction, CreatorPayout, Profile, PickCreditAccount, PickCreditPurchase } from '@/types';
import { formatCurrency, formatDateTime } from '@/lib/utils';

export default function WalletPage() {
  const { profile, creditAccount } = useAuth();
  const [account, setAccount] = useState<PickCreditAccount | null>(null);
  const [purchases, setPurchases] = useState<PickCreditPurchase[]>([]);
  const [earnings, setEarnings] = useState<CreatorEarning[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [pickEarnings, setPickEarnings] = useState<Array<{ pick_id: string | null; unlocks_count: number; earnings: number; sport_name: string | null; away_team: string | null; home_team: string | null; market: string | null; selection: string | null; week: number | null; season: number | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [showPickBreakdown, setShowPickBreakdown] = useState(false);
  const [subPayouts, setSubPayouts] = useState<CreatorPayout[]>([]);
  const [subscriberProfiles, setSubscriberProfiles] = useState<Map<string, Profile>>(new Map());

  useEffect(() => {
    async function loadData() {
      if (!profile) return;
      const [acctRes, purRes, earnRes, txRes, pickEarnRes, subPayRes] = await Promise.all([
        supabase.from('pick_credit_accounts').select('*').eq('user_id', profile.user_id).maybeSingle(),
        supabase.from('pick_credit_purchases').select('*').eq('user_id', profile.user_id).order('created_at', { ascending: false }),
        supabase.from('creator_earnings').select('*').eq('user_id', profile.user_id),
        supabase.from('transactions').select('*').eq('user_id', profile.user_id).order('created_at', { ascending: false }),
        supabase
          .from('creator_earnings')
          .select(`
            pick_id,
            unlocks_count,
            earnings,
            picks!inner(sport_name, away_team, home_team, market, selection, week, season)
          `)
          .eq('user_id', profile.user_id)
          .order('created_at', { ascending: false }),
        supabase.from('creator_payouts').select('*').eq('creator_id', profile.user_id).order('created_at', { ascending: false }),
      ]);

      setAccount(acctRes.data as PickCreditAccount | null);
      setPurchases((purRes.data as PickCreditPurchase[]) || []);
      setEarnings((earnRes.data as CreatorEarning[]) || []);
      setTransactions((txRes.data as Transaction[]) || []);
      setPickEarnings(
        ((pickEarnRes.data as Array<{ pick_id: string | null; unlocks_count: number; earnings: number; picks: { sport_name: string; away_team: string; home_team: string; market: string; selection: string; week: number; season: number } | null }> | null) || []).map((e) => ({
          pick_id: e.pick_id,
          unlocks_count: e.unlocks_count,
          earnings: Number(e.earnings),
          sport_name: e.picks?.sport_name ?? null,
          away_team: e.picks?.away_team ?? null,
          home_team: e.picks?.home_team ?? null,
          market: e.picks?.market ?? null,
          selection: e.picks?.selection ?? null,
          week: e.picks?.week ?? null,
          season: e.picks?.season ?? null,
        }))
      );

      setSubPayouts((subPayRes.data as CreatorPayout[]) || []);

      if ((subPayRes.data as CreatorPayout[])?.length > 0) {
        const subIds = new Set((subPayRes.data as CreatorPayout[]).map((p) => p.subscriber_id));
        const { data: subProfiles } = await supabase.from('profiles').select('*').in('user_id', Array.from(subIds));
        const map = new Map<string, Profile>();
        for (const p of (subProfiles as Profile[]) || []) {
          map.set(p.user_id, p);
        }
        setSubscriberProfiles(map);
      }

      setLoading(false);
    }
    loadData();
  }, [profile]);

  const totalEarnings = earnings.reduce((sum, e) => sum + Number(e.earnings), 0);
  const totalUnlocks = pickEarnings.reduce((sum, e) => sum + e.unlocks_count, 0);
  const availableEarnings = transactions.filter((t) => t.status === 'available').reduce((sum, t) => sum + Number(t.amount), 0);
  const minWithdrawal = 25.00;

  const subEarningsAvailable = subPayouts.filter((p) => p.status === 'available').reduce((sum, p) => sum + Number(p.amount), 0);
  const subEarningsTotal = subPayouts.reduce((sum, p) => sum + Number(p.amount), 0);
  const activeSubscriberCount = new Set(subPayouts.map((p) => p.subscriber_id)).size;

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="h-8 w-32 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="h-48 rounded-2xl bg-ink-800 animate-pulse" />
      </div>
    );
  }

  const creditsRemaining = account?.credits_remaining ?? 0;
  const totalSpent = purchases.reduce((sum, p) => sum + Number(p.amount_paid), 0);
  const totalCreatorFund = purchases.reduce((sum, p) => sum + Number(p.creator_fund_amount), 0);

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Wallet className="text-gold-400" size={32} />
          <h1 className="font-display font-black text-4xl text-white">LOCKMART WALLET</h1>
        </div>
        <p className="text-ink-300">Your pick credits and creator earnings center.</p>
      </div>

      {/* Pick Credits Section */}
      <div className="mb-8 p-6 rounded-2xl bg-gradient-card border border-ink-700">
        <div className="flex items-center gap-2 mb-4">
          <Coins size={20} className="text-gold-400" />
          <h2 className="font-display font-black text-xl text-white">PICK CREDITS</h2>
        </div>

        {account ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-ink-400 font-semibold uppercase mb-1">Credits Remaining</div>
                <div className="font-display font-bold text-gold-400 text-lg">{creditsRemaining}</div>
              </div>
              <div>
                <div className="text-xs text-ink-400 font-semibold uppercase mb-1">Total Spent</div>
                <div className="font-display font-bold text-white text-lg">{formatCurrency(totalSpent)}</div>
              </div>
              <div>
                <div className="text-xs text-ink-400 font-semibold uppercase mb-1">Auto-Recharge</div>
                <div className="font-display font-bold text-white text-lg">
                  {account.auto_recharge_enabled ? `${account.auto_recharge_bundle} picks` : 'Off'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-ink-400">
              <InfinityIcon size={14} className="text-gold-400" />
              Credits never expire — use them anytime.
            </div>
            <div className="pt-4 border-t border-ink-700">
              <Link
                to="/membership"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-ink-800 border border-ink-600 text-white font-semibold text-sm hover:border-gold-400/50 transition-all"
              >
                BUY MORE CREDITS
                <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        ) : (
          <div className="text-center py-6">
            <p className="text-ink-400 mb-4">No credit account yet.</p>
            <Link
              to="/membership"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all"
            >
              BUY PICKS
            </Link>
          </div>
        )}
      </div>

      {/* Creator Earnings Section */}
      <div className="mb-8 p-6 rounded-2xl bg-gradient-card border border-ink-700">
        <div className="flex items-center gap-2 mb-4">
          <DollarSign size={20} className="text-gold-400" />
          <h2 className="font-display font-black text-xl text-white">CREATOR EARNINGS</h2>
        </div>

        <div className="mb-6">
          <div className="text-xs text-ink-400 font-semibold uppercase mb-1">AVAILABLE EARNINGS</div>
          <div className="font-display font-black text-4xl text-gradient-gold">{formatCurrency(availableEarnings)}</div>
          <div className="flex items-center gap-4 mt-3">
            <div className="flex items-center gap-1.5">
              <Eye size={15} className="text-gold-400/70" />
              <span className="text-sm text-ink-300 font-medium">
                <span className="font-bold text-white">{totalUnlocks}</span> pick{totalUnlocks !== 1 ? 's' : ''} purchased
              </span>
            </div>
            <div className="w-px h-4 bg-ink-700" />
            <div className="flex items-center gap-1.5">
              <DollarSign size={15} className="text-gold-400/70" />
              <span className="text-sm text-ink-300 font-medium">
                <span className="font-bold text-white">{formatCurrency(totalEarnings)}</span> total earned
              </span>
            </div>
          </div>
        </div>

        {/* Per-pick earnings breakdown */}
        {pickEarnings.length > 0 && (
          <div className="mb-6">
            <button
              onClick={() => setShowPickBreakdown(!showPickBreakdown)}
              className="w-full flex items-center justify-between p-3 rounded-lg bg-ink-800/50 hover:bg-ink-800 transition-colors"
            >
              <span className="text-sm font-semibold text-ink-200 flex items-center gap-2">
                <TrendingUp size={16} className="text-gold-400" />
                View pick-by-pick breakdown
              </span>
              {showPickBreakdown ? <ChevronUp size={18} className="text-ink-400" /> : <ChevronDown size={18} className="text-ink-400" />}
            </button>
            {showPickBreakdown && (
              <div className="mt-2 space-y-2 max-h-80 overflow-y-auto pr-1">
                {pickEarnings.map((pe, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3 rounded-lg bg-ink-900/60 border border-ink-700/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        {pe.sport_name && (
                          <span className="text-xs font-bold text-gold-400">{pe.sport_name}</span>
                        )}
                        {pe.week != null && pe.season != null && (
                          <span className="text-xs text-ink-500">{pe.season} W{pe.week}</span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-white truncate">
                        {pe.away_team && pe.home_team ? `${pe.away_team} vs ${pe.home_team}` : 'Unknown pick'}
                      </div>
                      {pe.market && pe.selection && (
                        <div className="text-xs text-ink-400 mt-0.5 flex items-center gap-1">
                          <Lock size={10} className="text-ink-500" />
                          {pe.market} — {pe.selection}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end ml-3 flex-shrink-0">
                      <div className="flex items-center gap-1">
                        <Eye size={12} className="text-gold-400/60" />
                        <span className="text-sm font-bold text-white">{pe.unlocks_count}</span>
                        <span className="text-xs text-ink-400">unlock{pe.unlocks_count !== 1 ? 's' : ''}</span>
                      </div>
                      <span className="font-bold text-gold-400 text-sm mt-0.5">+{formatCurrency(pe.earnings)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {pickEarnings.length === 0 && (
          <div className="mb-6 p-4 rounded-lg bg-ink-800/50 text-center">
            <p className="text-sm text-ink-400">No picks have been purchased yet. When other members unlock your picks, you\'ll earn from the Creator Fund.</p>
          </div>
        )}

        <div className="space-y-2 mb-6">
          <div className="flex justify-between p-3 rounded-lg bg-ink-800/50">
            <span className="text-sm text-ink-300">Creator Fund Earnings</span>
            <span className="font-bold text-white">{formatCurrency(availableEarnings)}</span>
          </div>
          <div className="flex justify-between p-3 rounded-lg bg-ink-800/50">
            <span className="text-sm text-ink-300">Minimum Withdrawal</span>
            <span className="font-bold text-ink-400">{formatCurrency(minWithdrawal)}</span>
          </div>
        </div>

        <button
          disabled={availableEarnings < minWithdrawal}
          className="w-full py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {availableEarnings >= minWithdrawal ? 'WITHDRAW FUNDS' : `Minimum withdrawal: ${formatCurrency(minWithdrawal)}`}
        </button>
        <p className="mt-3 text-xs text-ink-500">
          {formatCurrency(totalCreatorFund)} of your purchases have gone to the Creator Fund. Payouts via Stripe Connect when available.
        </p>
      </div>

      {/* Subscription Earnings Section */}
      <div className="mb-8 p-6 rounded-2xl bg-gradient-card border border-gold-400/20">
        <div className="flex items-center gap-2 mb-4">
          <Sparkles size={20} className="text-gold-400" />
          <h2 className="font-display font-black text-xl text-white">SUBSCRIPTION EARNINGS</h2>
        </div>

        <div className="mb-6">
          <div className="text-xs text-ink-400 font-semibold uppercase mb-1">AVAILABLE FROM SUBSCRIPTIONS</div>
          <div className="font-display font-black text-4xl text-gradient-gold">{formatCurrency(subEarningsAvailable)}</div>
          <div className="flex items-center gap-4 mt-3">
            <div className="flex items-center gap-1.5">
              <Sparkles size={15} className="text-gold-400/70" />
              <span className="text-sm text-ink-300 font-medium">
                <span className="font-bold text-white">{activeSubscriberCount}</span> subscriber{activeSubscriberCount !== 1 ? 's' : ''}
              </span>
            </div>
            <div className="w-px h-4 bg-ink-700" />
            <div className="flex items-center gap-1.5">
              <DollarSign size={15} className="text-gold-400/70" />
              <span className="text-sm text-ink-300 font-medium">
                <span className="font-bold text-white">{formatCurrency(subEarningsTotal)}</span> total earned
              </span>
            </div>
          </div>
        </div>

        {subPayouts.length > 0 ? (
          <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-thin">
            {subPayouts.map((payout) => {
              const subscriber = subscriberProfiles.get(payout.subscriber_id);
              return (
                <div key={payout.id} className="flex items-center justify-between p-3 rounded-lg bg-ink-800/50">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 text-sm overflow-hidden">
                      {subscriber?.avatar_url ? (
                        <img src={subscriber.avatar_url} alt={subscriber?.username} className="w-full h-full object-cover" />
                      ) : (
                        subscriber?.username?.charAt(0).toUpperCase() || '?'
                      )}
                    </div>
                    <div>
                      <div className="font-semibold text-white text-sm">@{subscriber?.username || 'Unknown'}</div>
                      <div className="text-xs text-ink-400">
                        {new Date(payout.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-xs font-bold px-2 py-1 rounded ${
                      payout.status === 'available' ? 'bg-success-500/20 text-success-500' :
                      payout.status === 'withdrawn' ? 'bg-ink-700 text-ink-400' :
                      'bg-warning-500/20 text-warning-500'
                    }`}>
                      {payout.status.toUpperCase()}
                    </span>
                    <span className="font-bold text-gold-400 text-sm">+{formatCurrency(Number(payout.amount))}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 rounded-lg bg-ink-800/50 text-center">
            <p className="text-sm text-ink-400">No subscription earnings yet. Enable creator subscriptions on your profile to start earning from fans.</p>
          </div>
        )}
      </div>

      {/* Transaction History */}
      <div>
        <h2 className="font-display font-black text-xl text-white mb-4">TRANSACTION HISTORY</h2>
        {transactions.length === 0 ? (
          <div className="p-6 rounded-xl bg-ink-800 border border-ink-700 text-center">
            <p className="text-ink-400">No transactions yet.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {transactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between p-3 rounded-xl bg-gradient-card border border-ink-700">
                <div>
                  <div className="font-semibold text-white text-sm">{tx.transaction_id}</div>
                  <div className="text-xs text-ink-400">
                    {tx.source.replace(/_/g, ' ')} — {formatDateTime(tx.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-gold-400">{formatCurrency(Number(tx.amount))}</span>
                  <span className={`text-xs font-bold px-2 py-1 rounded ${
                    tx.status === 'available' ? 'bg-success-500/20 text-success-500' :
                    tx.status === 'Processing' || tx.status === 'Withdrawal Requested' ? 'bg-warning-500/20 text-warning-500' :
                    tx.status === 'Paid' ? 'bg-success-500/20 text-success-500' :
                    tx.status === 'Failed' || tx.status === 'Reversed' ? 'bg-error-500/20 text-error-500' :
                    'bg-ink-700 text-ink-400'
                  }`}>
                    {tx.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
