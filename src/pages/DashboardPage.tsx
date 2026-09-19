import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Trophy, Calendar, Lock, Layers, Unlock, Wallet,
  TrendingUp, Flame, ChevronRight, Crown,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Pick, Transaction, Parlay, PickCreditAccount } from '@/types';
import { calculateRecord, formatRecord, formatWinPct, formatCurrency, buildLeaderboard, calculateUnits, formatUnits } from '@/lib/utils';
import { gradePicks } from '@/lib/oddsApi';

interface DashboardCard {
  to: string;
  icon: typeof Trophy;
  title: string;
  description: string;
  accent: string;
}

const cards: DashboardCard[] = [
  { to: '/leaderboard', icon: Trophy, title: 'Leaderboard', description: 'See who really knows ball. Compare records and streaks across all LockMart handicappers.', accent: 'text-gold-400' },
  { to: '/games', icon: Calendar, title: 'Games', description: 'Browse live odds across NFL, NCAA, NBA, MLB, and NHL. Lock picks or build multi-game parlays.', accent: 'text-gold-400' },
  { to: '/my-picks', icon: Lock, title: 'My Picks', description: 'Every pick you have submitted. Filter by sport, season, and week to track your record.', accent: 'text-gold-400' },
  { to: '/my-parlays', icon: Layers, title: 'My Parlays', description: 'Combine picks across multiple games into one parlay for bigger payouts.', accent: 'text-gold-400' },
  { to: '/my-unlocked', icon: Unlock, title: 'My Unlocked Picks', description: 'Picks you have unlocked from other LockMart handicappers. Cannot be reshared.', accent: 'text-gold-400' },
  { to: '/wallet', icon: Wallet, title: 'Wallet', description: 'View your pick credits, creator earnings, and transaction history. Withdraw earnings anytime.', accent: 'text-gold-400' },
];

export default function DashboardPage() {
  const { profile } = useAuth();
  const [myPicks, setMyPicks] = useState<Pick[]>([]);
  const [creditAccount, setCreditAccount] = useState<PickCreditAccount | null>(null);
  const [availableEarnings, setAvailableEarnings] = useState(0);
  const [myParlays, setMyParlays] = useState<Parlay[]>([]);
  const [topPick, setTopPick] = useState<{ username: string; winPct: number } | null>(null);
  const [myRank, setMyRank] = useState<number | null>(null);
  const [totalPlayers, setTotalPlayers] = useState(0);
  const [myUnits, setMyUnits] = useState(0);
  const [totalUnlocks, setTotalUnlocks] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      if (!profile) return;
      await gradePicks();
      const [picksRes, acctRes, txRes, parlaysRes, allPicksRes, unlocksRes] = await Promise.all([
        supabase.from('picks').select('*').eq('user_id', profile.user_id).order('submitted_at', { ascending: false }),
        supabase.from('pick_credit_accounts').select('*').eq('user_id', profile.user_id).maybeSingle(),
        supabase.from('transactions').select('*').eq('user_id', profile.user_id).eq('status', 'available'),
        supabase.from('parlays').select('*').eq('user_id', profile.user_id).order('submitted_at', { ascending: false }),
        supabase.from('picks').select('username,result'),
        supabase.from('unlocked_picks').select('pick_id', { count: 'exact', head: true }).not('pick_id', 'is', null),
      ]);

      setMyPicks((picksRes.data as Pick[]) || []);
      setCreditAccount(acctRes.data as PickCreditAccount | null);
      setAvailableEarnings((txRes.data as Transaction[])?.reduce((sum, t) => sum + Number(t.amount), 0) || 0);
      setMyParlays((parlaysRes.data as Parlay[]) || []);
      setTotalUnlocks(unlocksRes.count || 0);

      const allPicks = (allPicksRes.data as Pick[]) || [];
      const userMap = new Map<string, { wins: number; losses: number; pushes: number }>();
      for (const p of allPicks) {
        const cur = userMap.get(p.username) || { wins: 0, losses: 0, pushes: 0 };
        if (p.result === 'WIN') cur.wins++;
        else if (p.result === 'LOSS') cur.losses++;
        else if (p.result === 'PUSH') cur.pushes++;
        userMap.set(p.username, cur);
      }
      let best: { username: string; winPct: number } | null = null;
      for (const [username, rec] of userMap) {
        const graded = rec.wins + rec.losses + rec.pushes;
        if (graded < 5) continue;
        const pct = (rec.wins / graded) * 100;
        if (!best || pct > best.winPct) best = { username, winPct: pct };
      }
      setTopPick(best);

      const leaderboard = buildLeaderboard(allPicks);
      const rank = leaderboard.findIndex((e) => e.username === profile?.username);
      setMyRank(rank >= 0 ? rank + 1 : null);
      setTotalPlayers(leaderboard.length);
      setMyUnits(calculateUnits(myPicks));

      setLoading(false);
    }
    loadData();
  }, [profile]);

  const myRecord = calculateRecord(myPicks);
  const pendingPicks = myPicks.filter((p) => p.result === 'pending').length;
  const pendingParlays = myParlays.filter((p) => p.status === 'pending').length;
  const creditsRemaining = creditAccount?.credits_remaining ?? 0;

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      {/* Welcome header */}
      <div className="mb-8 animate-fade-in flex items-center gap-5">
        <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-gradient-gold flex items-center justify-center font-display font-black text-3xl text-ink-950 overflow-hidden flex-shrink-0">
          {profile?.avatar_url ? (
            <img src={profile.avatar_url} alt={profile?.username} className="w-full h-full object-cover" />
          ) : (
            profile?.username?.charAt(0).toUpperCase()
          )}
        </div>
        <div>
          <h1 className="font-display font-black text-3xl md:text-5xl text-white mb-2">
            WELCOME BACK, <span className="text-gradient-gold">{profile?.username?.toUpperCase()}</span>
          </h1>
          <p className="text-ink-300 text-base md:text-lg">Your LockMart command center. Pick a destination below.</p>
        </div>
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-8 animate-slide-up">
        <StatCard
          label="Your Record"
          value={formatRecord(myRecord)}
          sub={formatWinPct(myRecord.winPercentage)}
          icon={TrendingUp}
        />
        <StatCard
          label="Units"
          value={`${formatUnits(myUnits)}u`}
          sub={myUnits > 0 ? 'In profit' : myUnits < 0 ? 'In the red' : 'Break even'}
          icon={TrendingUp}
          accent={myUnits > 0 ? 'text-success-500' : myUnits < 0 ? 'text-error-500' : undefined}
        />
        <StatCard
          label="Leaderboard Rank"
          value={myRank ? `#${myRank}` : '—'}
          sub={myRank ? `of ${totalPlayers} handicappers` : 'No graded picks yet'}
          icon={Trophy}
          accent={myRank && myRank <= 3 ? 'text-gold-400' : undefined}
        />
        <StatCard
          label="Pending Picks"
          value={String(pendingPicks)}
          sub={pendingPicks === 0 ? 'All graded' : 'Awaiting results'}
          icon={Lock}
        />
        <StatCard
          label="Active Parlays"
          value={String(pendingParlays)}
          sub={`${myParlays.length} total`}
          icon={Layers}
        />
        <StatCard
          label="Credits"
          value={String(creditsRemaining)}
          sub={creditsRemaining > 0 ? 'Available' : 'Buy more to unlock'}
          icon={Crown}
          accent={creditsRemaining > 0 ? 'text-gold-400' : 'text-error-500'}
        />
        <StatCard
          label="Pick Unlocks"
          value={String(totalUnlocks)}
          sub={totalUnlocks === 0 ? 'No unlocks yet' : 'Across all your picks'}
          icon={Unlock}
          accent={totalUnlocks > 0 ? 'text-gold-400' : undefined}
        />
      </div>

      {/* Leaderboard highlight */}
      {topPick && (
        <Link
          to="/leaderboard"
          className="block mb-8 p-5 rounded-2xl bg-gradient-card border border-gold-400/20 hover:border-gold-400/40 transition-all duration-200 group animate-slide-up"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-gradient-gold flex items-center justify-center flex-shrink-0">
                <Crown size={24} className="text-ink-950" />
              </div>
              <div>
                <div className="text-xs font-semibold text-gold-400 uppercase tracking-wider mb-0.5">Top Handicapper</div>
                <div className="font-display font-black text-xl text-white">
                  @{topPick.username}
                  <span className="ml-3 text-gold-400">{formatWinPct(topPick.winPct)}</span>
                </div>
              </div>
            </div>
            <ChevronRight size={24} className="text-ink-500 group-hover:text-gold-400 group-hover:translate-x-1 transition-all" />
          </div>
        </Link>
      )}

      {/* CTA cards grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card, i) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group p-6 rounded-2xl bg-gradient-card border border-ink-700 hover:border-gold-400/40 transition-all duration-300 animate-slide-up"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <div className="flex items-start justify-between mb-4">
                <div className="w-12 h-12 rounded-xl bg-ink-800 border border-ink-700 flex items-center justify-center group-hover:bg-gold-400/10 group-hover:border-gold-400/30 transition-all duration-300">
                  <Icon size={24} className={card.accent} />
                </div>
                <ChevronRight size={20} className="text-ink-600 group-hover:text-gold-400 group-hover:translate-x-1 transition-all duration-300" />
              </div>
              <h3 className="font-display font-black text-lg text-white mb-2 group-hover:text-gold-400 transition-colors">
                {card.title}
              </h3>
              <p className="text-sm text-ink-400 leading-relaxed">
                {card.description}
              </p>
            </Link>
          );
        })}
      </div>

      {/* Earnings teaser */}
      {availableEarnings > 0 && (
        <Link
          to="/wallet"
          className="block mt-6 p-5 rounded-2xl bg-gradient-card border border-success-500/20 hover:border-success-500/40 transition-all duration-200 group animate-fade-in"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-success-500/10 flex items-center justify-center flex-shrink-0">
                <Wallet size={24} className="text-success-500" />
              </div>
              <div>
                <div className="text-xs font-semibold text-success-500 uppercase tracking-wider mb-0.5">Available Earnings</div>
                <div className="font-display font-black text-2xl text-white">{formatCurrency(availableEarnings)}</div>
              </div>
            </div>
            <span className="text-sm font-semibold text-success-500 group-hover:text-success-600 transition-colors">
              Withdraw →
            </span>
          </div>
        </Link>
      )}

      {/* Empty state nudge */}
      {myPicks.length === 0 && !loading && (
        <div className="mt-8 p-8 rounded-2xl bg-gradient-card border border-gold-400/20 text-center animate-fade-in">
          <Flame size={40} className="text-gold-400 mx-auto mb-4" />
          <h3 className="font-display font-black text-2xl text-white mb-2">Ready to make your first pick?</h3>
          <p className="text-ink-400 mb-6 max-w-md mx-auto">
            Browse live game lines, lock in your pick, and start building your record today.
          </p>
          <Link
            to="/games"
            className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all duration-300"
          >
            <Calendar size={18} />
            BROWSE GAMES
          </Link>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, sub, icon: Icon, accent }: { label: string; value: string; sub: string; icon: typeof Trophy; accent?: string }) {
  return (
    <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
      <div className="flex items-center gap-2 mb-2">
        <Icon size={16} className="text-gold-400" />
        <span className="text-xs font-semibold text-ink-400 uppercase tracking-wider">{label}</span>
      </div>
      <div className={`font-display font-black text-2xl ${accent || 'text-white'}`}>{value}</div>
      <div className="text-xs text-ink-500 mt-0.5">{sub}</div>
    </div>
  );
}
