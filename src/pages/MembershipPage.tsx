import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Coins, RefreshCw, AlertCircle, Zap, Infinity as InfinityIcon, TrendingUp, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { PickCreditAccount, PickCreditPurchase, CreditBundle } from '@/types';
import { formatCurrency, formatDateTime } from '@/lib/utils';

const BUNDLES: CreditBundle[] = [
  {
    size: 10,
    price: 10,
    creatorFundContribution: 5,
    label: 'STARTER PACK',
    perPick: '$1.00',
  },
  {
    size: 25,
    price: 25,
    creatorFundContribution: 12.5,
    label: 'PRO PACK',
    perPick: '$1.00',
    popular: true,
  },
];

const CREATOR_PAYOUT_PER_UNLOCK = 0.50;

export default function MembershipPage() {
  const { profile, creditAccount, refreshCredits } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [account, setAccount] = useState<PickCreditAccount | null>(null);
  const [purchases, setPurchases] = useState<PickCreditPurchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [autoRecharge, setAutoRecharge] = useState(false);
  const [autoRechargeBundle, setAutoRechargeBundle] = useState<string>('10');
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (searchParams.get('checkout') === 'success') {
      setMessage('Payment received — your picks will be added to your balance as soon as Stripe confirms it (usually a few seconds). Refresh if they do not appear shortly.');
    } else if (searchParams.get('checkout') === 'cancelled') {
      setErrorMessage('Checkout was cancelled — you were not charged.');
    }
    if (searchParams.get('checkout')) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    async function loadData() {
      if (!profile) return;
      const [acctRes, purRes] = await Promise.all([
        supabase.from('pick_credit_accounts').select('*').eq('user_id', profile.user_id).maybeSingle(),
        supabase.from('pick_credit_purchases').select('*').eq('user_id', profile.user_id).order('created_at', { ascending: false }),
      ]);
      const acct = acctRes.data as PickCreditAccount | null;
      setAccount(acct);
      setPurchases((purRes.data as PickCreditPurchase[]) || []);
      if (acct) {
        setAutoRecharge(acct.auto_recharge_enabled);
        setAutoRechargeBundle(acct.auto_recharge_bundle || '10');
      }
      setLoading(false);
    }
    loadData();
  }, [profile]);

  async function handlePurchase(bundle: CreditBundle) {
    if (!profile || purchasing) return;
    setPurchasing(true);
    setMessage('');
    setErrorMessage('');

    // Funnel analytics: a checkout attempt began (fire-and-forget)
    supabase.rpc('record_purchase_dropoff', { p_kind: 'credits', p_bundle_size: bundle.size })
      .then(() => {}, () => {});

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/stripe-checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ kind: 'credits', bundle_size: bundle.size }),
      });

      if (!response.ok) {
        supabase.rpc('log_checkout_failure').then(() => {}, () => {});
        setErrorMessage('Could not start checkout. Please try again.');
        setPurchasing(false);
        return;
      }

      const data = await response.json();
      if (data?.url) {
        window.location.href = data.url;
        return;
      }

      setErrorMessage('Could not start checkout. Please try again.');
    } catch {
      setErrorMessage('Something went wrong starting checkout.');
    }

    setPurchasing(false);
  }

  async function handleAutoRechargeToggle() {
    if (!profile || !account) return;
    const newValue = !autoRecharge;
    setAutoRecharge(newValue);

    const { error } = await supabase
      .from('pick_credit_accounts')
      .update({
        auto_recharge_enabled: newValue,
        auto_recharge_bundle: autoRechargeBundle,
      })
      .eq('user_id', profile.user_id);

    if (error) {
      setAutoRecharge(!newValue);
      setErrorMessage('Could not update auto-recharge. Please try again.');
      return;
    }

    refreshCredits();
  }

  async function handleAutoRechargeBundleChange(bundle: string) {
    if (!profile || !account) return;
    setAutoRechargeBundle(bundle);

    const { error } = await supabase
      .from('pick_credit_accounts')
      .update({ auto_recharge_bundle: bundle })
      .eq('user_id', profile.user_id);

    if (error) {
      setErrorMessage('Could not change the auto-recharge bundle. Please try again.');
      return;
    }

    refreshCredits();
  }

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-5xl mx-auto">
        <div className="h-8 w-48 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="grid grid-cols-2 gap-4">
          {[1, 2].map((i) => <div key={i} className="h-64 rounded-2xl bg-ink-800 animate-pulse" />)}
        </div>
      </div>
    );
  }

  const creditsRemaining = account?.credits_remaining ?? 0;

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display font-black text-4xl text-white mb-2">BUY PICKS</h1>
        <p className="text-ink-300">Purchase pick credits that never expire. Use them whenever you want.</p>
      </div>

      {message && (
        <div className="mb-6 p-4 rounded-xl bg-success-500/10 border border-success-500/20 flex items-center gap-2">
          <Check size={20} className="text-success-500" />
          <p className="text-sm text-success-500">{message}</p>
        </div>
      )}

      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl bg-error-500/10 border border-error-500/20 flex items-center gap-2">
          <p className="text-sm text-error-500">{errorMessage}</p>
        </div>
      )}

      {/* Credits balance banner */}
      <div className="mb-6 p-5 rounded-2xl bg-gradient-card border border-gold-400/20 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-xl bg-gold-400/10 flex items-center justify-center">
            <Coins size={28} className="text-gold-400" />
          </div>
          <div>
            <div className="text-xs text-ink-400 font-semibold uppercase tracking-wider">Your Pick Credits</div>
            <div className="font-display font-black text-3xl text-white">{creditsRemaining}</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-ink-400 font-semibold uppercase tracking-wider">Never Expires</div>
          <div className="flex items-center gap-1 text-gold-400 text-sm font-bold mt-1">
            <InfinityIcon size={16} />
            No expiration
          </div>
        </div>
      </div>

      {/* Bundle cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        {BUNDLES.map((bundle) => (
          <div
            key={bundle.size}
            className={`relative p-6 rounded-2xl border-2 transition-all ${
              bundle.popular
                ? 'border-gold-400/40 bg-gradient-card'
                : 'border-ink-700 bg-gradient-card'
            }`}
          >
            {bundle.popular && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-gradient-gold text-ink-950 text-xs font-bold">
                BEST VALUE
              </div>
            )}

            <div className="text-center mb-6 pt-2">
              <h3 className="font-display font-black text-2xl text-white mb-1">{bundle.label}</h3>
              <div className="font-display font-black text-4xl text-gradient-gold">
                {formatCurrency(bundle.price)}
              </div>
            </div>

            <div className="mb-6 text-center">
              <div className="font-display font-black text-3xl text-white flex items-center justify-center gap-2">
                <Coins size={24} className="text-gold-400" />
                {bundle.size}
              </div>
              <div className="text-sm text-ink-400">pick credits</div>
            </div>

            <div className="mb-6 space-y-2">
              <div className="flex items-center gap-2 text-sm text-ink-300">
                <Check size={16} className="text-success-500 flex-shrink-0" />
                {bundle.perPick} per pick
              </div>
              <div className="flex items-center gap-2 text-sm text-ink-300">
                <Check size={16} className="text-success-500 flex-shrink-0" />
                Credits never expire
              </div>
              <div className="flex items-center gap-2 text-sm text-ink-300">
                <Check size={16} className="text-success-500 flex-shrink-0" />
                {formatCurrency(bundle.creatorFundContribution)} to Creator Fund
              </div>
              <div className="flex items-center gap-2 text-sm text-ink-300">
                <Check size={16} className="text-success-500 flex-shrink-0" />
                Creators earn {formatCurrency(CREATOR_PAYOUT_PER_UNLOCK)} per unlock
              </div>
            </div>

            <button
              onClick={() => handlePurchase(bundle)}
              disabled={purchasing}
              className="w-full py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Zap size={18} />
              {purchasing ? 'PROCESSING...' : `BUY ${bundle.size} PICKS`}
            </button>
          </div>
        ))}
      </div>

      {/* Auto-recharge section */}
      <div className="mb-8 p-6 rounded-2xl bg-gradient-card border border-ink-700">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-start gap-3">
            <RefreshCw size={22} className="text-gold-400 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display font-black text-lg text-white">Auto-Recharge</h3>
              <p className="text-sm text-ink-400 mt-1">
                Never run out of picks. When you hit 0 credits, we'll automatically charge you for a new bundle.
              </p>
            </div>
          </div>
          <button
            onClick={handleAutoRechargeToggle}
            className={`relative w-14 h-7 rounded-full transition-all flex-shrink-0 ${
              autoRecharge ? 'bg-gradient-gold' : 'bg-ink-700'
            }`}
          >
            <div
              className={`absolute top-0.5 w-6 h-6 rounded-full bg-white transition-all ${
                autoRecharge ? 'left-7' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        {autoRecharge && (
          <div className="flex gap-2 mt-4 pt-4 border-t border-ink-700">
            {BUNDLES.map((bundle) => (
              <button
                key={bundle.size}
                onClick={() => handleAutoRechargeBundleChange(String(bundle.size))}
                className={`flex-1 py-3 rounded-lg font-display font-bold text-sm transition-all ${
                  autoRechargeBundle === String(bundle.size)
                    ? 'bg-gold-400/20 border border-gold-400 text-gold-400'
                    : 'bg-ink-800 border border-ink-700 text-ink-300 hover:text-white'
                }`}
              >
                {bundle.size} picks — {formatCurrency(bundle.price)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Creator fund info */}
      <div className="mb-4 p-4 rounded-xl bg-gold-400/5 border border-gold-400/20">
        <div className="flex items-start gap-2">
          <TrendingUp size={18} className="text-gold-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm text-gold-400 font-semibold">
              50% of every purchase goes to the LockMart Creator Fund.
            </p>
            <p className="text-xs text-ink-400 mt-1">
              When someone unlocks your pick, you earn {formatCurrency(CREATOR_PAYOUT_PER_UNLOCK)} from the Creator Fund. Every account is eligible.
            </p>
          </div>
        </div>
      </div>

      {/* Purchase history */}
      <div className="mt-8">
        <h2 className="font-display font-black text-xl text-white mb-4">PURCHASE HISTORY</h2>
        {purchases.length === 0 ? (
          <div className="p-6 rounded-xl bg-ink-800 border border-ink-700 text-center">
            <p className="text-ink-400">No purchases yet.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {purchases.map((pur) => (
              <div key={pur.id} className="flex items-center justify-between p-3 rounded-xl bg-gradient-card border border-ink-700">
                <div>
                  <div className="font-semibold text-white text-sm">
                    {pur.bundle_size} pick credits
                  </div>
                  <div className="text-xs text-ink-400">
                    {formatDateTime(pur.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-gold-400">{formatCurrency(Number(pur.amount_paid))}</span>
                  <span className={`text-xs font-bold px-2 py-1 rounded ${
                    pur.status === 'completed' ? 'bg-success-500/20 text-success-500' :
                    pur.status === 'pending' ? 'bg-warning-500/20 text-warning-500' :
                    'bg-error-500/20 text-error-500'
                  }`}>
                    {pur.status.toUpperCase()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* No refunds policy */}
      <div className="mt-4 p-4 rounded-xl bg-ink-800/50 border border-ink-700">
        <div className="flex items-start gap-2">
          <AlertCircle size={18} className="text-ink-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm text-ink-300 font-semibold">No Refunds</p>
            <p className="text-xs text-ink-400 mt-1">
              All pick credit purchases are final. Credits do not expire and remain in your account until used.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
