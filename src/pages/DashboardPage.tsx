import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Trophy, Calendar, Lock, Layers, Unlock, Wallet,
  TrendingUp, Flame, ChevronRight, Crown,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Pick, Parlay, PickCreditAccount } from '@/types';
import { calculateRecord, formatRecord, formatWinPct, formatCurrency, calculateUnits, formatUnits } from '@/lib/utils';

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
  { to: '/creators', icon: Trophy, title: 'Creators', description: 'Browse every handicapper on LockMart by record, win rate, sport, and subscription price.', accent: 'text-gold-400' },
  { to: '/wallet', icon: Wallet, title: 'Wallet', description: 'View your pick credits, creator earnings, and transaction history. Withdraw earnings anytime.', accent: 'text-gold-400' },
];

interface DashboardRankings {
  top: { username: string; win_pct: number } | null;
  my_rank: number | null;
  total_players: number;
}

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
  const [followedActivity, setFollowedActivity] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      if (!profile) return;
      // Rankings come from a server RPC — previously this page downloaded the
      // entire picks table on every visit just to find the top handicapper
      // and the viewer's own rank.
      const [picksRes, acctRes, txRes, parlaysRes, ranksRes, unlocksRes] = await Promise.all([
        supabase.from('picks').select('*').eq('user_id', profile.user_id).order('submitted_at', { ascending: false }),
        supabase.from('pick_credit_accounts').select('*').eq('user_id', profile.user_id).maybeSingle(),
        supabase.from('transactions').select('amount').eq('user_id', profile.user_id).eq('status', 'available').limit(200),
        supabase.from('parlays').select('*').eq('user_id', profile.user_id).order('submitted_at', { ascending: false }),
        supabase.rpc('get_dashboard_rankings'),
        supabase.from('unlocked_picks').select('pick_id', { count: 'exact', head: true }).eq('user_id', profile.user_id),
      ]);

      // Recent picks from creators the member follows (retention surface)
      const { data: followed } = await supabase
        .from('follows')
        .select('followee_id')
        .eq('follower_id', profile.user_id);
      const followeeIds = ((followed as { followee_id: string }[]) || []).map((f) => f.followee_id);
      if (followeeIds.length > 0) {
        const { data: recentFollowed } = await supabase
          .from('picks')
          .select('id, username, sport_name, away_team, home_team, submitted_at')
          .in('user_id', followeeIds)
          .order('submitted_at', { ascending: false })
          .limit(6);
        setFollowedActivity((recentFollowed as unknown as Pick[]) || []);
      } else {
        setFollowedActivity([]);
      }

      const myPicksData = (picksRes.data as Pick[]) || [];
      setMyPicks(myPicksData);
      setCreditAccount(acctRes.data as PickCreditAccount | null);
      setAvailableEarnings((txRes.data as { amount: number | string }[])?.reduce((sum, t) => sum + Number(t.amount), 0) || 0);
      setMyParlays((parlaysRes.data as Parlay[]) || []);
      setTotalUnlocks(unlocksRes.count || 0);

      const ranks = (ranksRes.data as unknown as DashboardRankings) || null;
      if (ranks) {
        setTopPick(ranks.top ? { username: ranks.top.username, winPct: Number(ranks.top.win_pct) } : null);
        setMyRank(ranks.my_rank);
        setTotalPlayers(ranks.total_players || 0);
      }
      setMyUnits(calculateUnits(myPicksData));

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

      {/* First-unlock nudge: members holding credits who have never unlocked anything */}
      {!loading && creditsRemaining > 0 && totalUnlocks === 0 && (
        <Link
          to="/creators"
          className="block mb-8 p-5 rounded-2xl bg-gradient-to-r from-gold-400/10 to-transparent border border-gold-400/30 hover:border-gold-400/50 transition-all duration-200 group animate-fade-in"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-gradient-gold flex items-center justify-center flex-shrink-0">
                <Unlock size={24} className="text-ink-950" />
              </div>
              <div>
                <div className="text-xs font-semibold text-gold-400 uppercase tracking-wider mb-0.5">You have {creditsRemaining} credit{creditsRemaining === 1 ? '' : 's'} ready</div>
                <div className="font-display font-black text-xl text-white">Unlock your first pick from a proven handicapper</div>
                <div className="text-sm text-ink-400 mt-0.5">1 credit = 1 locked pick revealed. Credits never expire.</div>
              </div>
            </div>
            <ChevronRight size={24} className="text-ink-500 group-hover:text-gold-400 group-hover:translate-x-1 transition-all" />
          </div>
        </Link>
      )}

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

      {/* Followed creators — recent activity */}
      {followedActivity.length > 0 && (
        <div className="mt-6 animate-fade-in">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display font-bold text-white">FROM CREATORS YOU FOLLOW</h3>
            <Link to="/following" className="text-xs font-semibold text-gold-400 hover:text-gold-300">View all →</Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {followedActivity.slice(0, 4).map((item) => (
              <Link
                key={item.id}
                to={`/profile/${item.username}`}
                className="flex items-center justify-between p-4 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 text-sm flex-shrink-0">
                    {item.username.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">@{item.username} locked a new pick</div>
                    <div className="text-xs text-ink-400 truncate">
                      {item.sport_name} — {item.away_team} @ {item.home_team}
                    </div>
                  </div>
                </div>
                <div className="text-xs text-ink-500 flex-shrink-0 ml-3">
                  {new Date(item.submitted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </div>
              </Link>
            ))}
          </div>
        </div>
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
