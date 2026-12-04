import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Lock, Check, AlertTriangle, Loader2, ArrowRight, TrendingUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { storePendingReferral } from '@/lib/creatorLinks';
import type { Profile, Pick } from '@/types';
import { calculateRecord, formatRecord, formatWinPct } from '@/lib/utils';

export default function CreatorSharePage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { session } = useAuth();
  const [creator, setCreator] = useState<Profile | null>(null);
  const [stats, setStats] = useState<{ record: string; winPct: string; graded: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    async function load() {
      const { data, error } = await supabase.rpc('claim_creator_link', { p_slug: slug });
      if (cancelled) return;
      if (error || !data || !(data as { ok?: boolean }).ok) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      const info = data as { creator_id: string; username: string };

      storePendingReferral(slug as string);

      const [profileRes, picksRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('user_id', info.creator_id).maybeSingle(),
        supabase.from('picks').select('result').eq('user_id', info.creator_id),
      ]);
      if (cancelled) return;

      const p = profileRes.data as Profile | null;
      if (!p || !p.is_creator_enabled) {
        setNotFound(true);
      } else {
        setCreator(p);
        const picks = (picksRes.data as Pick[]) || [];
        const record = calculateRecord(picks);
        setStats({
          record: formatRecord(record),
          winPct: formatWinPct(record.winPercentage),
          graded: record.total,
        });
      }
      setLoading(false);
    }

    load();
    return () => { cancelled = true; };
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center">
        <div className="w-12 h-12 rounded-full border-4 border-ink-700 border-t-gold-400 animate-spin" />
      </div>
    );
  }

  if (notFound || !creator) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center px-6">
        <div className="text-center">
          <p className="text-ink-400 text-lg mb-4">This creator link is not available.</p>
          <Link to="/" className="text-gold-400 font-semibold">Go to LockMart</Link>
        </div>
      </div>
    );
  }

  function go() {
    navigate(`/profile/${creator?.username}`);
  }

  return (
    <div className="min-h-screen bg-gradient-dark flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        {/* Creator promo card */}
        <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-ink-950 via-ink-900 to-ink-950 border-2 border-gold-400/20 mb-6">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-gold" />
          <div className="absolute bottom-0 left-0 w-full h-1 bg-gradient-gold" />

          <div className="p-6">
            <div className="text-center mb-4">
              <span className="font-display font-black text-2xl text-white">
                LOCK<span className="text-gradient-gold">MART</span>
              </span>
            </div>

            <div className="flex justify-center mb-4">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gold-400/10 border border-gold-400/30">
                <TrendingUp size={16} className="text-gold-400" />
                <span className="font-display font-black text-sm text-gold-400 tracking-widest">FEATURED CREATOR</span>
              </div>
            </div>

            <div className="text-center mb-4">
              <div className="w-20 h-20 mx-auto mb-3 rounded-2xl bg-gradient-gold flex items-center justify-center font-display font-black text-3xl text-ink-950 overflow-hidden">
                {creator.avatar_url ? (
                  <img src={creator.avatar_url} alt={creator.username} className="w-full h-full object-cover" />
                ) : (
                  creator.username.charAt(0).toUpperCase()
                )}
              </div>
              <div className="flex items-center justify-center gap-2 mb-1">
                <span className="font-display font-black text-2xl text-white">@{creator.username}</span>
                {creator.is_verified && <Check size={18} className="text-gold-400" />}
              </div>
              {creator.subscription_bio && (
                <p className="text-sm text-ink-300 max-w-xs mx-auto">{creator.subscription_bio}</p>
              )}
            </div>

            <div className="border-t border-ink-700 my-4" />

            {stats && (
              <div className="flex items-center justify-center gap-6 text-sm mb-4">
                <div className="text-center">
                  <div className="font-display font-black text-xl text-white">{stats.record}</div>
                  <div className="text-xs text-ink-400">Record</div>
                </div>
                <div className="text-center">
                  <div className="font-display font-black text-xl text-gold-400">{stats.winPct}</div>
                  <div className="text-xs text-ink-400">Win %</div>
                </div>
                <div className="text-center">
                  <div className="font-display font-black text-xl text-white">{stats.graded}</div>
                  <div className="text-xs text-ink-400">Graded picks</div>
                </div>
              </div>
            )}

            <div className="rounded-xl bg-gradient-gold p-4 text-center">
              <div className="font-display font-black text-ink-950 text-lg">
                SUBSCRIBE FOR {creator.subscription_price}/MO
              </div>
              <div className="font-display font-bold text-ink-950 text-sm mt-1">
                UNLOCK ALL OF @{creator.username.toUpperCase()}'S PICKS
              </div>
            </div>

            <div className="text-center mt-3">
              <span className="font-display font-black text-gold-400 text-sm tracking-widest">LOCKMART.COM</span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-3">
          <button
            onClick={go}
            className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all flex items-center justify-center gap-2"
          >
            {session ? `VIEW @${creator.username.toUpperCase()}'S PICKS` : 'JOIN & FOLLOW'}
            <ArrowRight size={20} />
          </button>
          {!session && (
            <Link
              to="/signup"
              className="block w-full py-3 rounded-xl bg-ink-800 border border-ink-700 text-white font-semibold text-center hover:border-gold-400/30 transition-all"
            >
              CREATE YOUR PROFILE
            </Link>
          )}
        </div>

        <div className="mt-6 p-3 rounded-xl bg-ink-800/50 border border-ink-700">
          <div className="flex items-start gap-2">
            <Lock size={14} className="text-gold-400 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-ink-400">
              Statistics shown are from verified graded picks. Past performance does not guarantee future results.
              LockMart is not a sportsbook. 18+ only.
            </p>
          </div>
        </div>

        <div className="mt-3 p-3 rounded-xl bg-ink-800/50 border border-ink-700">
          <div className="flex items-start gap-2">
            <AlertTriangle size={14} className="text-gold-400 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-ink-400">
              Picks are locked until unlocked. Subscribing does not guarantee profit.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
