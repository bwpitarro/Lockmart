import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CreditCard, Loader2, X, Calendar, DollarSign, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { formatCurrency } from '@/lib/utils';
import type { CreatorSubscription, Profile } from '@/types';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function SubscriptionsPage() {
  const { session, refreshSubscriptions } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [subs, setSubs] = useState<CreatorSubscription[]>([]);
  const [creators, setCreators] = useState<Map<string, Profile>>(new Map());
  const [loading, setLoading] = useState(true);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (searchParams.get('checkout') === 'success') {
      setNotice({
        kind: 'success',
        text: 'Payment received — your subscription activates as soon as Stripe confirms it (usually a few seconds). Refresh if it does not appear shortly.',
      });
    } else if (searchParams.get('checkout') === 'cancelled') {
      setNotice({ kind: 'error', text: 'Checkout was cancelled — you were not charged.' });
    }
    if (searchParams.get('checkout')) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    async function loadData() {
      if (!session) return;
      const { data: subsData } = await supabase
        .from('creator_subscriptions')
        .select('*')
        .eq('subscriber_id', session.user.id)
        .order('created_at', { ascending: false });
      const subsList = (subsData as CreatorSubscription[]) || [];
      setSubs(subsList);

      if (subsList.length > 0) {
        const creatorIds = subsList.map((s) => s.creator_id);
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('*')
          .in('user_id', creatorIds);
        const map = new Map<string, Profile>();
        for (const p of (profilesData as Profile[]) || []) {
          map.set(p.user_id, p);
        }
        setCreators(map);
      }
      setLoading(false);
    }
    loadData();
  }, [session]);

  async function handleCancel(sub: CreatorSubscription) {
    if (!session || cancelingId) return;
    setCancelingId(sub.id);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/stripe-cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ subscription_id: sub.id }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        if (payload?.error === 'ALREADY_SCHEDULED') {
          setSubs((prev) =>
            prev.map((s) =>
              s.id === sub.id
                ? { ...s, cancel_scheduled_at: s.current_period_end } as CreatorSubscription
                : s
            )
          );
          setNotice({ kind: 'success', text: 'This cancellation was already scheduled.' });
        } else {
          setNotice({ kind: 'error', text: 'Could not cancel the subscription. Please try again.' });
        }
        setCancelingId(null);
        return;
      }

      const data = await response.json();
      if (data?.ok) {
        setSubs((prev) =>
          prev.map((s) => (s.id === sub.id ? { ...s, cancel_scheduled_at: data.cancel_scheduled_at } : s))
        );
        setNotice({
          kind: 'success',
          text: `Cancellation scheduled. Recurring billing has stopped — you keep full access through ${formatDate(
            data.cancel_scheduled_at || sub.current_period_end
          )}. You will not be charged again.`,
        });
        refreshSubscriptions();
      }
    } catch {
      setNotice({ kind: 'error', text: 'Something went wrong cancelling the subscription.' });
    }

    setCancelingId(null);
  }

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="h-8 w-48 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="space-y-3">
          {[1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-ink-800 animate-pulse" />)}
        </div>
      </div>
    );
  }

  const activeSubs = subs.filter((s) => s.status === 'active');
  const canceledSubs = subs.filter((s) => s.status !== 'active');
  const totalMonthly = activeSubs
    .filter((s) => !s.cancel_scheduled_at)
    .reduce((sum, s) => sum + Number(s.monthly_price), 0);

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display font-black text-4xl text-white mb-2">MY SUBSCRIPTIONS</h1>
        <p className="text-ink-300">Manage your creator subscriptions. Cancel anytime — access continues until the paid-through date.</p>
      </div>

      {notice && (
        <div
          className={`mb-6 p-4 rounded-xl flex items-start gap-2 ${
            notice.kind === 'success'
              ? 'bg-success-500/10 border border-success-500/20'
              : 'bg-error-500/10 border border-error-500/20'
          }`}
        >
          {notice.kind === 'success' ? (
            <CheckCircle2 size={20} className="text-success-500 flex-shrink-0" />
          ) : (
            <AlertCircle size={20} className="text-error-500 flex-shrink-0" />
          )}
          <p className={`text-sm ${notice.kind === 'success' ? 'text-success-500' : 'text-error-500'}`}>
            {notice.text}
          </p>
        </div>
      )}

      {activeSubs.length > 0 && (
        <div className="mb-6 p-4 rounded-xl bg-gradient-card border border-gold-400/20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <CreditCard size={20} className="text-gold-400" />
            <span className="text-sm text-ink-300 font-semibold">Active Monthly Spend</span>
          </div>
          <span className="font-display font-black text-2xl text-gold-400">{formatCurrency(totalMonthly)}/mo</span>
        </div>
      )}

      {subs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-gradient-card border border-ink-700 text-center">
          <p className="text-ink-400 text-lg mb-4">No subscriptions yet.</p>
          <Link
            to="/leaderboard"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all"
          >
            FIND CREATORS TO SUBSCRIBE
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {activeSubs.map((sub) => {
            const creator = creators.get(sub.creator_id);
            const scheduled = Boolean(sub.cancel_scheduled_at);
            const periodEnd = new Date(sub.current_period_end);
            const daysLeft = Math.max(0, Math.ceil((periodEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
            return (
              <div key={sub.id} className="p-5 rounded-2xl bg-gradient-card border border-ink-700 hover:border-gold-400/20 transition-all">
                <div className="flex items-center gap-4">
                  <Link to={`/profile/${creator?.username}`} className="flex-shrink-0">
                    <div className="w-14 h-14 rounded-xl bg-gradient-gold flex items-center justify-center font-display font-black text-xl text-ink-950 overflow-hidden">
                      {creator?.avatar_url ? (
                        <img src={creator.avatar_url} alt={creator?.username} className="w-full h-full object-cover" />
                      ) : (
                        creator?.username.charAt(0).toUpperCase() || '?'
                      )}
                    </div>
                  </Link>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link to={`/profile/${creator?.username}`} className="font-display font-bold text-lg text-white hover:text-gold-400 transition-colors">
                        @{creator?.username || 'Unknown'}
                      </Link>
                      {scheduled && (
                        <span className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded bg-warning-500/20 text-warning-500">
                          <Clock size={12} />
                          CANCELLATION SCHEDULED
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 mt-1 text-sm text-ink-400 flex-wrap">
                      <span className="flex items-center gap-1">
                        <DollarSign size={14} className="text-gold-400" />
                        {formatCurrency(Number(sub.monthly_price))}/mo
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar size={14} />
                        {scheduled
                          ? `Paid through ${formatDate(sub.current_period_end)}`
                          : `Next billing date ${formatDate(sub.current_period_end)}`}
                      </span>
                      <span>
                        {daysLeft} day{daysLeft !== 1 ? 's' : ''} left
                      </span>
                    </div>
                    {scheduled && (
                      <p className="text-xs text-ink-500 mt-1">
                        You will not be charged again. Access ends after {formatDate(sub.current_period_end)} unless you resubscribe.
                      </p>
                    )}
                  </div>
                  {!scheduled && (
                    <button
                      onClick={() => handleCancel(sub)}
                      disabled={cancelingId === sub.id}
                      className="flex-shrink-0 px-4 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-sm font-semibold hover:border-error-500/40 hover:text-error-500 transition-all disabled:opacity-50"
                    >
                      {cancelingId === sub.id ? <Loader2 size={16} className="animate-spin" /> : 'CANCEL'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {canceledSubs.map((sub) => {
            const creator = creators.get(sub.creator_id);
            return (
              <div key={sub.id} className="p-5 rounded-2xl bg-ink-800/30 border border-ink-700 opacity-60">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-xl bg-ink-800 flex items-center justify-center font-display font-black text-xl text-ink-500 overflow-hidden">
                    {creator?.avatar_url ? (
                      <img src={creator.avatar_url} alt={creator?.username} className="w-full h-full object-cover" />
                    ) : (
                      creator?.username.charAt(0).toUpperCase() || '?'
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="font-display font-bold text-lg text-ink-400">@{creator?.username || 'Unknown'}</span>
                    <div className="flex items-center gap-2 mt-1 text-sm text-ink-500">
                      <X size={14} />
                      Canceled — {formatCurrency(Number(sub.monthly_price))}/mo
                    </div>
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
