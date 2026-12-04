import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { TrendingUp, Lock, ShieldCheck, DollarSign, Trophy, ArrowRight, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { CreatorFund, Profile } from '@/types';
import { formatRecord, formatWinPct, formatCurrency, formatCurrencyShort } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';

interface LeaderboardRow {
  username: string;
  wins: number;
  losses: number;
  pushes: number;
  total: number;
  win_pct: number;
}

export default function HomePage() {
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const [topEntries, setTopEntries] = useState<LeaderboardRow[]>([]);
  const [creatorFund, setCreatorFund] = useState<CreatorFund | null>(null);
  const [topProfiles, setTopProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && session) {
      navigate('/dashboard', { replace: true });
    }
  }, [session, authLoading, navigate]);

  useEffect(() => {
    async function loadData() {
      // Server-side leaderboard aggregation — previously this page downloaded
      // the entire picks table on every visit just to show 3 entries.
      const [lbRes, fundRes] = await Promise.all([
        supabase.rpc('get_leaderboard', { p_sport: 'all', p_season: null, p_min_picks: 0 }),
        supabase.from('creator_fund').select('*').maybeSingle(),
      ]);

      setTopEntries(((lbRes.data as LeaderboardRow[]) || []).slice(0, 3));
      setCreatorFund(fundRes.data as CreatorFund);

      // Load a few profiles for leaderboard preview
      const { data: profileData } = await supabase
        .from('profiles')
        .select('*')
        .limit(10);
      setTopProfiles((profileData as Profile[]) || []);
      setLoading(false);
    }
    loadData();
  }, []);

  const leaderboard = topEntries.map((e) => ({
    username: e.username,
    wins: e.wins,
    losses: e.losses,
    pushes: e.pushes,
    total: e.total,
    winPercentage: e.win_pct,
  }));

  return (
    <div className="bg-ink-950">
      {/* HERO */}
      <section className="relative min-h-screen flex items-center justify-center overflow-hidden bg-gradient-hero">
        {/* Background pattern */}
        <div className="absolute inset-0 opacity-5">
          <div className="absolute inset-0" style={{
            backgroundImage: `radial-gradient(circle at 25% 25%, #edb820 1px, transparent 1px), radial-gradient(circle at 75% 75%, #edb820 1px, transparent 1px)`,
            backgroundSize: '40px 40px',
          }} />
        </div>
        {/* Glow effects */}
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-gold-400/5 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-gold-400/5 rounded-full blur-3xl" />

        <div className="relative z-10 text-center px-6 max-w-4xl mx-auto">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gold-400/10 border border-gold-400/20 mb-8 animate-fade-in">
            <span className="w-2 h-2 rounded-full bg-gold-400 animate-pulse" />
            <span className="text-xs font-semibold text-gold-400 tracking-widest">SPORTS PICK MARKETPLACE</span>
          </div>

          <h1 className="font-display font-black text-6xl md:text-8xl lg:text-9xl tracking-tighter text-white mb-2 animate-slide-up">
            LOCK<span className="text-gradient-gold">MART</span>
          </h1>

          <p className="font-display font-bold text-lg md:text-xl text-ink-300 tracking-[0.3em] mb-8 animate-slide-up">
            SPORTS PICK MARKETPLACE
          </p>

          <h2 className="font-display font-black text-3xl md:text-5xl text-white mb-6 animate-slide-up">
            TEST YOUR BALL KNOWLEDGE.
          </h2>

          <p className="text-lg md:text-xl text-ink-300 mb-10 max-w-2xl mx-auto animate-slide-up">
            Post your picks. Build your record. See who really knows ball.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 justify-center mb-10 animate-slide-up">
            <Link
              to="/signup"
              className="px-8 py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold-lg transition-all duration-300 transform hover:scale-105"
            >
              CREATE YOUR PROFILE
            </Link>
            <Link
              to="/signin"
              className="px-8 py-4 rounded-xl bg-ink-800 text-white font-display font-bold text-lg border border-ink-600 hover:border-gold-400/50 transition-all duration-300"
            >
              SIGN IN
            </Link>
          </div>

          <div className="flex items-center justify-center gap-2 text-sm text-ink-400 animate-fade-in">
            <ShieldCheck size={18} className="text-gold-400" />
            <span className="font-semibold">18+ ONLY</span>
            <span className="text-ink-500">—</span>
            <span>You must be 18 years or older to create a LockMart account.</span>
          </div>
        </div>
      </section>

      {/* LEADERBOARD CTA */}
      <section className="py-20 px-6 bg-ink-900">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 mb-4">
              <Trophy className="text-gold-400" size={28} />
              <h2 className="font-display font-black text-4xl md:text-5xl text-white">
                WHO REALLY KNOWS BALL?
              </h2>
            </div>
            <p className="text-lg text-ink-300">See who's actually winning.</p>
          </div>

          <div className="space-y-3 mb-8">
            {!loading && leaderboard.map((entry, i) => (
              <div
                key={entry.username}
                className="flex items-center gap-4 p-5 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all duration-200 group"
              >
                <div className={`flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center font-display font-black text-xl ${
                  i === 0 ? 'bg-gradient-gold text-ink-950' : 'bg-ink-800 text-gold-400'
                }`}>
                  #{i + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="font-display font-bold text-lg text-white">
                    @{entry.username}
                  </span>
                </div>
                <div className="text-right">
                  <div className="font-display font-bold text-xl text-white">
                    {formatRecord({ wins: entry.wins, losses: entry.losses, pushes: entry.pushes, total: entry.total, winPercentage: entry.winPercentage })}
                  </div>
                  <div className="text-gold-400 font-semibold text-sm">
                    {formatWinPct(entry.winPercentage)}
                  </div>
                </div>
              </div>
            ))}
            {loading && (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 rounded-xl bg-ink-800 animate-pulse" />
                ))}
              </div>
            )}
          </div>

          <div className="text-center">
            <Link
              to="/signup"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-xl bg-ink-800 text-white font-display font-bold border border-ink-600 hover:border-gold-400/50 transition-all duration-300 group"
            >
              VIEW LEADERBOARD
              <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
            </Link>
            <p className="mt-3 text-xs text-ink-500">
              Full leaderboard access requires a LockMart account
            </p>
          </div>
        </div>
      </section>

      {/* CREATOR FUND */}
      <section className="py-20 px-6 bg-gradient-dark relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-gold-400/5 rounded-full blur-3xl" />
        <div className="relative max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 mb-6">
            <DollarSign className="text-gold-400" size={28} />
            <h2 className="font-display font-black text-3xl md:text-4xl text-white">
              THE LOCKMART CREATOR FUND
            </h2>
          </div>

          <div className="my-10">
            <div className="font-display font-black text-6xl md:text-8xl text-gradient-gold text-shadow-gold tabular-nums">
              {creatorFund ? formatCurrencyShort(creatorFund.total_balance) : '—'}
            </div>
            <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-success-500/10 border border-success-500/20">
              <TrendingUp size={18} className="text-success-500" />
              <span className="font-bold text-success-500">
                {creatorFund ? `+ ${formatCurrencyShort(creatorFund.monthly_addition)} THIS MONTH` : 'GROWING EVERY MONTH'}
              </span>
            </div>
          </div>

          <p className="text-lg md:text-xl text-ink-300 max-w-2xl mx-auto mb-10">
            The more LockMart grows, the more opportunity there is for creators to earn from the picks members choose.
          </p>

          <Link
            to="/signup"
            className="inline-flex items-center gap-2 px-8 py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold-lg transition-all duration-300 transform hover:scale-105"
          >
            BECOME A CREATOR
          </Link>
          <p className="mt-4 text-sm text-ink-400">
            Every LockMart account is automatically eligible to become a creator by posting picks.
          </p>
        </div>
      </section>

      {/* SPORTSBOOK DISCLAIMER */}
      <section className="py-20 px-6 bg-ink-900">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gold-400/10 border border-gold-400/20 mb-6">
            <AlertTriangle size={32} className="text-gold-400" />
          </div>
          <h2 className="font-display font-black text-3xl md:text-5xl text-white mb-4">
            LOCKMART IS NOT A SPORTSBOOK.
          </h2>
          <p className="text-lg text-ink-300 mb-6 max-w-2xl mx-auto">
            LockMart does not accept wagers, facilitate betting, or hold betting funds.
          </p>
          <p className="text-base text-ink-400 mb-4 max-w-2xl mx-auto">
            LockMart is a sports pick marketplace where users post, discover, track, and access sports picks.
          </p>
          <p className="text-sm text-ink-500 mb-8 max-w-2xl mx-auto leading-relaxed">
            Picks are opinion and commentary only — nothing on LockMart is financial advice, and no creator,
            pick, or subscription implies any chance of profit or any guarantee of performance. Past results
            never indicate future outcomes. 18+ only. Availability varies by state.
          </p>
          <div className="inline-block px-8 py-4 rounded-xl bg-gradient-gold">
            <span className="font-display font-black text-2xl text-ink-950 tracking-wider">
              NO BETS. JUST PICKS.
            </span>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="py-20 px-6 bg-gradient-dark">
        <div className="max-w-5xl mx-auto">
          <h2 className="font-display font-black text-4xl md:text-5xl text-white text-center mb-12">
            HOW IT WORKS
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { icon: '📝', title: 'POST YOUR PICKS', desc: 'Select from real game lines. Lock in your pick. Build your permanent record.' },
              { icon: '📊', title: 'BUILD YOUR RECORD', desc: 'Every pick is timestamped and graded automatically. Your stats calculate themselves.' },
              { icon: '💰', title: 'EARN FROM THE FUND', desc: 'When paying members choose your picks, you earn from the Creator Fund. No approval needed.' },
            ].map((step, i) => (
              <div key={i} className="p-8 rounded-2xl bg-gradient-card border border-ink-700 hover:border-gold-400/20 transition-all duration-300">
                <div className="text-4xl mb-4">{step.icon}</div>
                <h3 className="font-display font-black text-xl text-white mb-3">{step.title}</h3>
                <p className="text-sm text-ink-300 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="py-24 px-6 bg-ink-950 relative overflow-hidden">
        <div className="absolute inset-0 opacity-5">
          <div className="absolute inset-0" style={{
            backgroundImage: `linear-gradient(45deg, #edb820 25%, transparent 25%, transparent 75%, #edb820 75%, #edb820), linear-gradient(45deg, #edb820 25%, transparent 25%, transparent 75%, #edb820 75%, #edb820)`,
            backgroundSize: '20px 20px',
            backgroundPosition: '0 0, 10px 10px',
          }} />
        </div>
        <div className="relative max-w-3xl mx-auto text-center">
          <Lock className="mx-auto text-gold-400 mb-6" size={48} />
          <h2 className="font-display font-black text-4xl md:text-6xl text-white mb-6">
            READY TO LOCK IN?
          </h2>
          <p className="text-lg text-ink-300 mb-10 max-w-xl mx-auto">
            Join LockMart today. Create your profile, post your picks, and see where you rank.
          </p>
          <Link
            to="/signup"
            className="inline-flex items-center gap-2 px-10 py-5 rounded-xl bg-gradient-gold text-ink-950 font-display font-black text-xl hover:shadow-gold-lg transition-all duration-300 transform hover:scale-105"
          >
            CREATE YOUR PROFILE
            <ArrowRight size={24} />
          </Link>
        </div>
      </section>
    </div>
  );
}
