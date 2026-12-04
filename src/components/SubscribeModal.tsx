import { useState } from 'react';
import { X, Check, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { formatCurrency } from '@/lib/utils';
import type { Profile } from '@/types';

interface SubscribeModalProps {
  creator: Profile;
  onClose: () => void;
  onSubscribed: () => void;
}

export default function SubscribeModal({ creator, onClose, onSubscribed }: SubscribeModalProps) {
  const { session, refreshSubscriptions } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const price = Number(creator.subscription_price);

  async function handleSubscribe() {
    if (!session) return;
    setLoading(true);
    setError('');

    // Funnel analytics: a checkout attempt began (fire-and-forget)
    supabase.rpc('record_purchase_dropoff', { p_kind: 'subscription', p_creator_id: creator.user_id })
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
        body: JSON.stringify({ kind: 'subscription', creator_id: creator.user_id }),
      });

      if (response.status === 409) {
        setError('You are already subscribed to this creator.');
        setLoading(false);
        return;
      }
      if (response.status === 403) {
        const payload = await response.json().catch(() => null);
        if (payload?.error === 'CREATOR_INELIGIBLE') {
          setError('This creator cannot accept new subscriptions right now.');
        } else {
          setError('LockMart is currently unavailable in your state.');
        }
        setLoading(false);
        return;
      }
      if (response.status === 400) {
        const payload = await response.json().catch(() => null);
        if (payload?.error === 'INVALID_CREATOR') {
          setError('You cannot subscribe to yourself.');
        } else {
          setError('Could not start checkout. Please try again.');
        }
        setLoading(false);
        return;
      }

      if (!response.ok) {
        supabase.rpc('log_checkout_failure').then(() => {}, () => {});
        setError('Could not start checkout. Please try again.');
        setLoading(false);
        return;
      }

      const data = await response.json();
      if (data?.url) {
        window.location.href = data.url;
        return;
      }

      setError('Could not start checkout. Please try again.');
    } catch {
      setError('Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-ink-950/80 backdrop-blur-sm animate-fade-in" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-gradient-card border border-gold-400/30 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative p-6">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-ink-400 hover:text-white hover:bg-ink-800 transition-all"
          >
            <X size={20} />
          </button>

          {/* Creator header */}
          <div className="flex items-center gap-4 mb-6">
            <div className="w-16 h-16 rounded-2xl bg-gradient-gold flex items-center justify-center font-display font-black text-2xl text-ink-950 overflow-hidden flex-shrink-0">
              {creator.avatar_url ? (
                <img src={creator.avatar_url} alt={creator.username} className="w-full h-full object-cover" />
              ) : (
                creator.username.charAt(0).toUpperCase()
              )}
            </div>
            <div>
              <h2 className="font-display font-black text-xl text-white">@{creator.username}</h2>
              {creator.is_verified && (
                <div className="flex items-center gap-1 text-gold-400 text-sm">
                  <Check size={14} /> Verified Creator
                </div>
              )}
            </div>
          </div>

          {/* Promo bio */}
          {creator.subscription_bio && (
            <p className="text-sm text-ink-300 mb-6 leading-relaxed">{creator.subscription_bio}</p>
          )}

          {/* Price */}
          <div className="text-center mb-6 p-5 rounded-xl bg-ink-800/50 border border-ink-700">
            <div className="flex items-center justify-center gap-2 mb-1">
              <Sparkles size={20} className="text-gold-400" />
              <span className="text-xs font-bold text-gold-400 uppercase tracking-widest">Monthly Subscription</span>
            </div>
            <div className="font-display font-black text-5xl text-gradient-gold mb-1">
              {formatCurrency(price)}
            </div>
            <p className="text-sm text-ink-400">per month — cancel anytime</p>
          </div>

          {/* What you get */}
          <div className="mb-6 space-y-2.5">
            <div className="flex items-center gap-2 text-sm text-ink-300">
              <Check size={16} className="text-success-500 flex-shrink-0" />
              Unlock ALL of @{creator.username}'s picks and parlays
            </div>
            <div className="flex items-center gap-2 text-sm text-ink-300">
              <Check size={16} className="text-success-500 flex-shrink-0" />
              Real-time access to new picks as they're posted
            </div>
            <div className="flex items-center gap-2 text-sm text-ink-300">
              <Check size={16} className="text-success-500 flex-shrink-0" />
              Support the handicapper directly — they keep 80%
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-error-500/10 border border-error-500/20">
              <p className="text-sm text-error-500">{error}</p>
            </div>
          )}

          <button
            onClick={handleSubscribe}
            disabled={loading}
            className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? (
              <><Loader2 size={20} className="animate-spin" /> SUBSCRIBING...</>
            ) : (
              <>SUBSCRIBE FOR {formatCurrency(price)}/MO</>
            )}
          </button>

          <p className="mt-3 text-center text-xs text-ink-500">
            Secure payment handled by Stripe. Your subscription activates as soon as payment is confirmed.
          </p>
        </div>
      </div>
    </div>
  );
}
