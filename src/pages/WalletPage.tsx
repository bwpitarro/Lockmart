import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet, DollarSign, TrendingUp, ArrowRight, Eye, Lock, ChevronDown, ChevronUp,
  Sparkles, Coins, Infinity as InfinityIcon, Landmark, CheckCircle2, Clock, XCircle, Loader2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { CreatorEarning, Transaction, CreatorPayout, Profile, PickCreditAccount, PickCreditPurchase } from '@/types';
import { formatCurrency, formatDateTime } from '@/lib/utils';

interface PayoutSummary {
  lifetime_earnings: number;
  available: number;
  reserved: number;
  withdrawn: number;
  unlock_earnings: number;
  subscription_earnings: number;
  fund_payout_earnings: number;
  min_withdrawal: number;
  active_request_id: string | null;
  connect_account_id: string | null;
  payouts_enabled: boolean;
  eligible: boolean;
}

interface PayoutRequestRow {
  id: string;
  amount: number;
  status: string;
  rejection_reason: string | null;
  stripe_payout_reference: string | null;
  requested_at: string;
  completed_at: string | null;
}

interface ConnectStatus {
  connected: boolean;
  onboarding_status: 'incomplete' | 'pending' | 'complete' | null;
  payouts_enabled: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  creator_fund_unlock: 'Pick unlock earning',
  creator_subscription: 'Subscription earning',
  creator_fund_payout: 'Creator Fund payout',
  withdrawal_request: 'Withdrawal',
};

const STATUS_STYLES: Record<string, string> = {
  available: 'bg-success-500/20 text-success-500',
  reserved: 'bg-warning-500/20 text-warning-500',
  paid: 'bg-success-500/20 text-success-500',
  reversed: 'bg-error-500/20 text-error-500',
  pending: 'bg-warning-500/20 text-warning-500',
  approved: 'bg-gold-400/20 text-gold-400',
  processing: 'bg-warning-500/20 text-warning-500',
  rejected: 'bg-error-500/20 text-error-500',
  failed: 'bg-error-500/20 text-error-500',
  withdrawn: 'bg-ink-700 text-ink-400',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`text-xs font-bold px-2 py-1 rounded whitespace-nowrap ${STATUS_STYLES[status] || 'bg-ink-700 text-ink-400'}`}>
      {status.replace(/_/g, ' ').toUpperCase()}
    </span>
  );
}

function ConnectCard({ status, onStart, starting }: { status: ConnectStatus | null; onStart: () => void; starting: boolean }) {
  if (status === null) return null;
  if (!status.connected || status.onboarding_status === 'incomplete') {
    return (
      <div className="mb-6 p-4 rounded-xl bg-ink-800/60 border border-ink-600">
        <div className="flex items-center gap-2 mb-1.5">
          <Landmark size={16} className="text-gold-400" />
          <span className="font-semibold text-white text-sm">Payout account</span>
        </div>
        <p className="text-xs text-ink-400 mb-3">
          Connect a Stripe account to receive withdrawals. Bank details are entered securely on Stripe — LockMart never sees them.
        </p>
        <button
          onClick={onStart}
          disabled={starting}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-gold text-ink-950 font-bold text-sm hover:shadow-gold transition-all disabled:opacity-50"
        >
          {starting ? <Loader2 size={14} className="animate-spin" /> : <Landmark size={14} />}
          {starting ? 'Opening Stripe…' : 'SET UP PAYOUTS'}
        </button>
      </div>
    );
  }
  if (status.onboarding_status === 'pending') {
    return (
      <div className="mb-6 p-4 rounded-xl bg-ink-800/60 border border-warning-500/30">
        <div className="flex items-center gap-2 mb-1.5">
          <Clock size={16} className="text-warning-500" />
          <span className="font-semibold text-white text-sm">Payout onboarding pending</span>
        </div>
        <p className="text-xs text-ink-400 mb-3">Stripe is still reviewing your details. You can continue or update them below.</p>
        <button onClick={onStart} disabled={starting} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink-800 border border-ink-600 text-white font-semibold text-sm hover:border-gold-400/50 transition-all disabled:opacity-50">
          {starting ? <Loader2 size={14} className="animate-spin" /> : <Landmark size={14} />}
          CONTINUE ONBOARDING
        </button>
      </div>
    );
  }
  return (
    <div className="mb-6 p-4 rounded-xl bg-ink-800/60 border border-success-500/30">
      <div className="flex items-center gap-2">
        <CheckCircle2 size={16} className="text-success-500" />
        <span className="font-semibold text-white text-sm">Payout account connected — withdrawals enabled</span>
      </div>
    </div>
  );
}

export default function WalletPage() {
  const { profile, creditAccount } = useAuth();
  const [account, setAccount] = useState<PickCreditAccount | null>(null);
  const [purchases, setPurchases] = useState<PickCreditPurchase[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [pickEarnings, setPickEarnings] = useState<Array<{ pick_id: string | null; unlocks_count: number; earnings: number; sport_name: string | null; away_team: string | null; home_team: string | null; market: string | null; selection: string | null; week: number | null; season: number | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [showPickBreakdown, setShowPickBreakdown] = useState(false);
  const [subPayouts, setSubPayouts] = useState<CreatorPayout[]>([]);
  const [subscriberProfiles, setSubscriberProfiles] = useState<Map<string, Profile>>(new Map());

  // Payout state (Phase 4)
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequestRow[]>([]);
  const [connectStatus, setConnectStatus] = useState<ConnectStatus | null>(null);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [connectBusy, setConnectBusy] = useState(false);
  const [payoutMessage, setPayoutMessage] = useState<string | null>(null);
  const [payoutError, setPayoutError] = useState('');

  const refreshPayoutData = useCallback(async () => {
    if (!profile) return;
    const [sumRes, reqRes, connRes] = await Promise.all([
      supabase.rpc('get_payout_summary'),
      supabase.from('payout_requests').select('*').eq('creator_id', profile.user_id).order('requested_at', { ascending: false }),
      supabase.functions.invoke('stripe-connect', { method: 'GET' }),
    ]);
    if (sumRes.error) {
      setPayoutError('Could not load your payout summary. Please refresh.');
    }
    if (sumRes.data) setSummary(sumRes.data as unknown as PayoutSummary);
    setPayoutRequests((reqRes.data as PayoutRequestRow[]) || []);
    if (!connRes.error && connRes.data) {
      setConnectStatus(connRes.data as ConnectStatus);
    } else {
      setConnectStatus({ connected: false, onboarding_status: null, payouts_enabled: false });
    }
  }, [profile]);

  useEffect(() => {
    async function loadData() {
      if (!profile) return;
      // Financial history is capped to the latest 100 rows per table and the
      // payout snapshot loads in parallel — previously every visit downloaded
      // the full financial history and serialized the payout round trips.
      const [acctRes, purRes, txRes, pickEarnRes, subPayRes] = await Promise.all([
        supabase.from('pick_credit_accounts').select('*').eq('user_id', profile.user_id).maybeSingle(),
        supabase.from('pick_credit_purchases').select('*').eq('user_id', profile.user_id).order('created_at', { ascending: false }).limit(100),
        supabase.from('transactions').select('*').eq('user_id', profile.user_id).order('created_at', { ascending: false }).limit(100),
        supabase
          .from('creator_earnings')
          .select(`
            pick_id,
            unlocks_count,
            earnings,
            picks!inner(sport_name, away_team, home_team, market, selection, week, season)
          `)
          .eq('user_id', profile.user_id)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('creator_payouts').select('*').eq('creator_id', profile.user_id).order('created_at', { ascending: false }).limit(100),
      ]);

      setAccount(acctRes.data as PickCreditAccount | null);
      setPurchases((purRes.data as PickCreditPurchase[]) || []);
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

      // Payout snapshot runs in parallel with the profile lookups, not after
      const subIds = ((subPayRes.data as CreatorPayout[]) || []).map((p) => p.subscriber_id);
      const [profileRes] = await Promise.all([
        subIds.length > 0
          ? supabase.from('profiles').select('*').in('user_id', Array.from(new Set(subIds)))
          : Promise.resolve({ data: [] as Profile[] | null }),
        refreshPayoutData(),
      ]);
      const map = new Map<string, Profile>();
      for (const p of (profileRes.data as Profile[]) || []) {
        map.set(p.user_id, p);
      }
      setSubscriberProfiles(map);

      setLoading(false);
    }
    loadData();
  }, [profile, refreshPayoutData]);

  const totalEarnings = summary ? Number(summary.lifetime_earnings) : 0;
  const availableEarnings = summary ? Number(summary.available) : 0;
  const reservedEarnings = summary ? Number(summary.reserved) : 0;
  const withdrawnTotal = summary ? Number(summary.withdrawn) : 0;
  const minWithdrawal = summary ? Number(summary.min_withdrawal) : 25;
  const unlockTotal = summary ? Number(summary.unlock_earnings) : 0;
  const subTotal = summary ? Number(summary.subscription_earnings) : 0;
  const totalUnlocks = pickEarnings.reduce((sum, e) => sum + e.unlocks_count, 0);

  const activeRequest = payoutRequests.find((r) => ['pending', 'approved', 'processing'].includes(r.status));
  const subEarningsAvailable = subPayouts.filter((p) => p.status === 'available').reduce((sum, p) => sum + Number(p.amount), 0);
  const subEarningsTotal = subPayouts.reduce((sum, p) => sum + Number(p.amount), 0);
  const activeSubscriberCount = new Set(subPayouts.map((p) => p.subscriber_id)).size;

  async function handleStartOnboarding() {
    setConnectBusy(true);
    setPayoutError('');
    try {
      const { data, error } = await supabase.functions.invoke('stripe-connect', {
        body: { action: 'start_onboarding' },
      });
      if (error || !data?.url) {
        setPayoutError('Could not open Stripe onboarding. Please try again shortly.');
        return;
      }
      window.location.href = data.url;
    } catch {
      setPayoutError('Could not open Stripe onboarding. Please check your connection and try again.');
    } finally {
      setConnectBusy(false);
    }
  }

  async function handleWithdraw() {
    setWithdrawBusy(true);
    setPayoutError('');
    setPayoutMessage(null);
    const amount = parseFloat(withdrawAmount);
    try {
      if (!Number.isFinite(amount) || amount <= 0) {
        setPayoutError('Enter a valid withdrawal amount.');
        return;
      }
      const { data, error } = await supabase.rpc('request_payout', { p_amount: amount });
      if (error) {
        if (error.message.includes('BELOW_MINIMUM')) {
          setPayoutError(`Minimum withdrawal is ${formatCurrency(minWithdrawal)}.`);
        } else if (error.message.includes('INSUFFICIENT_BALANCE')) {
          setPayoutError('That amount exceeds your available earnings.');
        } else if (error.message.includes('REQUEST_ALREADY_ACTIVE')) {
          setPayoutError('You already have a withdrawal request being processed.');
        } else if (
          error.message.includes('STATE_UNAVAILABLE') ||
          error.message.includes('STATE_UNVERIFIED') ||
          error.message.includes('STATE_UNKNOWN') ||
          error.message.includes('STATE_UNCERTAIN')
        ) {
          setPayoutError('LockMart is currently unavailable in your state.');
        } else if (error.message.includes('ACCOUNT_RESTRICTED')) {
          setPayoutError('Your account is currently restricted. Contact support if you believe this is a mistake.');
        } else if (error.message.includes('PLATFORM_UNAVAILABLE')) {
          setPayoutError('LockMart is temporarily unavailable. Please try again later.');
        } else {
          setPayoutError('Could not submit the request. Please try again.');
        }
        return;
      }
      setPayoutMessage(`Withdrawal request for ${formatCurrency(amount)} submitted. Your funds are reserved until an administrator reviews it.`);
      setWithdrawAmount('');
      await refreshPayoutData();
      // Prepend the new reserved-fee transaction instead of re-downloading the full history
      const txRes = await supabase
        .from('transactions')
        .select('*')
        .eq('user_id', profile!.user_id)
        .order('created_at', { ascending: false })
        .limit(1);
      if (txRes.data && txRes.data.length > 0) {
        setTransactions((prev) => [txRes.data![0] as Transaction, ...prev].slice(0, 100));
      }
    } finally {
      setWithdrawBusy(false);
    }
  }

  async function handleCancelRequest() {
    if (!activeRequest) return;
    setWithdrawBusy(true);
    setPayoutError('');
    setPayoutMessage(null);
    try {
      const { error } = await supabase.rpc('cancel_payout_request', { p_request_id: activeRequest.id });
      if (error) {
        setPayoutError('Could not cancel the request. Please try again.');
        return;
      }
      setPayoutMessage('Request cancelled — the reserved funds are back in your available balance.');
      await refreshPayoutData();
    } finally {
      setWithdrawBusy(false);
    }
  }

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
          <div className="text-xs text-ink-400 font-semibold uppercase mb-1">AVAILABLE TO WITHDRAW</div>
          <div className="font-display font-black text-4xl text-gradient-gold">{formatCurrency(availableEarnings)}</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase mb-0.5">Lifetime earned</div>
              <div className="font-bold text-white">{formatCurrency(totalEarnings)}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase mb-0.5">Withdrawn</div>
              <div className="font-bold text-white">{formatCurrency(withdrawnTotal)}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase mb-0.5">Reserved</div>
              <div className="font-bold text-warning-500">{formatCurrency(reservedEarnings)}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase mb-0.5">Eligible to request</div>
              <div className={`font-bold ${summary?.eligible ? 'text-success-500' : 'text-ink-400'}`}>
                {summary?.eligible ? 'Yes' : 'No'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 mt-3">
            <div className="flex items-center gap-1.5">
              <Eye size={15} className="text-gold-400/70" />
              <span className="text-sm text-ink-300 font-medium">
                <span className="font-bold text-white">{totalUnlocks}</span> pick{totalUnlocks !== 1 ? 's' : ''} purchased
              </span>
            </div>
          </div>
        </div>

        {/* Earnings by category */}
        <div className="space-y-2 mb-6">
          <div className="flex justify-between items-center p-3 rounded-lg bg-ink-800/50">
            <span className="text-sm text-ink-300 flex items-center gap-2">
              <Eye size={14} className="text-gold-400/70" /> Pick unlock earnings
            </span>
            <span className="font-bold text-white">{formatCurrency(unlockTotal)}</span>
          </div>
          <div className="flex justify-between items-center p-3 rounded-lg bg-ink-800/50">
            <span className="text-sm text-ink-300 flex items-center gap-2">
              <Sparkles size={14} className="text-gold-400/70" /> Subscription earnings
            </span>
            <span className="font-bold text-white">{formatCurrency(subTotal)}</span>
          </div>
          <div className="flex justify-between p-3 rounded-lg bg-ink-800/50">
            <span className="text-sm text-ink-300">Minimum withdrawal</span>
            <span className="font-bold text-ink-400">{formatCurrency(minWithdrawal)}</span>
          </div>
        </div>

        {/* Stripe Connect */}
        <ConnectCard status={connectStatus} onStart={handleStartOnboarding} starting={connectBusy} />

        {/* Withdrawal request */}
        <div className="mb-6">
          {activeRequest ? (
            <div className="p-4 rounded-xl bg-ink-800/60 border border-ink-600">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-white text-sm">
                  Active withdrawal request — {formatCurrency(Number(activeRequest.amount))}
                </span>
                <StatusBadge status={activeRequest.status} />
              </div>
              <p className="text-xs text-ink-400 mb-3">
                Requested {formatDateTime(activeRequest.requested_at)}. Funds stay reserved until an administrator completes the payout.
                {activeRequest.status === 'pending' && ' You can cancel while it is still pending.'}
              </p>
              {activeRequest.status === 'pending' && (
                <button
                  onClick={handleCancelRequest}
                  disabled={withdrawBusy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink-900 border border-ink-600 text-ink-300 font-semibold text-xs hover:border-error-500/50 hover:text-error-500 transition-all disabled:opacity-50"
                >
                  <XCircle size={14} /> CANCEL REQUEST
                </button>
              )}
            </div>
          ) : (
            <div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="number"
                  min={minWithdrawal}
                  step="0.01"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder={`Min ${formatCurrency(minWithdrawal)}`}
                  disabled={availableEarnings < minWithdrawal}
                  className="flex-1 px-4 py-3 rounded-xl bg-ink-900 border border-ink-600 text-white text-sm placeholder:text-ink-500 focus:border-gold-400/60 focus:outline-none disabled:opacity-40"
                />
                <button
                  onClick={handleWithdraw}
                  disabled={availableEarnings < minWithdrawal || withdrawBusy || !Number.isFinite(parseFloat(withdrawAmount)) || parseFloat(withdrawAmount) <= 0}
                  className="px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {withdrawBusy ? 'REQUESTING…' : 'REQUEST WITHDRAWAL'}
                </button>
              </div>
              {availableEarnings < minWithdrawal && (
                <p className="mt-2 text-xs text-ink-500">
                  You need at least {formatCurrency(minWithdrawal)} in available earnings to request a withdrawal (currently {formatCurrency(availableEarnings)}).
                </p>
              )}
            </div>
          )}
          {payoutMessage && (
            <div className="mt-3 p-3 rounded-lg bg-success-500/10 border border-success-500/30 text-sm text-success-500">
              {payoutMessage}
            </div>
          )}
          {payoutError && (
            <div className="mt-3 p-3 rounded-lg bg-error-500/10 border border-error-500/30 text-sm text-error-500">
              {payoutError}
            </div>
          )}
        </div>

        {/* Withdrawal history */}
        {payoutRequests.length > 0 && (
          <div className="mb-6">
            <div className="text-xs text-ink-400 font-semibold uppercase mb-2">Withdrawal history</div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto scrollbar-thin">
              {payoutRequests.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-ink-800/50 text-xs">
                  <div className="min-w-0 flex-1">
                    <span className="font-bold text-white">{formatCurrency(Number(r.amount))}</span>
                    <span className="text-ink-400 sm:ml-2 block sm:inline">{formatDateTime(r.requested_at)}</span>
                    {r.stripe_payout_reference && (
                      <span className="text-ink-500 ml-2" title={`Stripe reference: ${r.stripe_payout_reference}`}>
                        ref {r.stripe_payout_reference.slice(0, 12)}…
                      </span>
                    )}
                    {r.rejection_reason && (
                      <span className="text-error-500 ml-2" title={r.rejection_reason}>reason: {r.rejection_reason}</span>
                    )}
                  </div>
                  <StatusBadge status={r.status} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Per-pick earnings breakdown */}
        {pickEarnings.length > 0 && (
          <div>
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
          <div className="p-4 rounded-lg bg-ink-800/50 text-center">
            <p className="text-sm text-ink-400">No picks have been purchased yet. When other members unlock your picks, you'll earn from the Creator Fund.</p>
          </div>
        )}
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
                    <StatusBadge status={payout.status} />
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
              <div key={tx.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gradient-card border border-ink-700">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded ${tx.source === 'creator_subscription' ? 'bg-gold-400/15 text-gold-400' : 'bg-ink-700 text-ink-300'}`}>
                      {CATEGORY_LABELS[tx.source] || tx.source.replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs text-ink-500">{tx.transaction_id}</span>
                  </div>
                  <div className="text-xs text-ink-400 mt-1">
                    {formatDateTime(tx.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className={`font-bold ${Number(tx.amount) < 0 ? 'text-ink-300' : 'text-gold-400'}`}>
                    {Number(tx.amount) < 0 ? '' : '+'}{formatCurrency(Number(tx.amount))}
                  </span>
                  <StatusBadge status={tx.status || 'available'} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
