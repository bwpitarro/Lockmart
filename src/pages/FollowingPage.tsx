import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Users, Lock, Search, Unlock, Check, Loader2, Layers, UserPlus, UserCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Pick, Profile, Parlay, ParlayLeg, FeedItem } from '@/types';
import { parlayAsPick } from '@/lib/utils';

interface FollowingPick extends FeedItem {
  picker_avatar_url: string | null;
}

interface SearchUser {
  user_id: string;
  username: string;
  avatar_url: string | null;
  is_verified: boolean;
}

export default function FollowingPage() {
  const { profile, session, creditAccount, refreshCredits } = useAuth();
  const [picks, setPicks] = useState<FollowingPick[]>([]);
  const [loading, setLoading] = useState(true);
  const [followingCount, setFollowingCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [unlockedPickIds, setUnlockedPickIds] = useState<Set<string>>(new Set());
  const [unlockedParlayIds, setUnlockedParlayIds] = useState<Set<string>>(new Set());
  const [unlockError, setUnlockError] = useState('');
  const [unlockingPickId, setUnlockingPickId] = useState<string | null>(null);

  // User search state
  const [userSearch, setUserSearch] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [followedIds, setFollowedIds] = useState<Set<string>>(new Set());
  const [followLoadingId, setFollowLoadingId] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      if (!profile) {
        setLoading(false);
        return;
      }

      const { data: followsData } = await supabase
        .from('follows')
        .select('followee_id')
        .eq('follower_id', profile.user_id);

      const followeeIds = (followsData || []).map((f: { followee_id: string }) => f.followee_id);
      setFollowingCount(followeeIds.length);
      setFollowedIds(new Set(followeeIds));

      if (followeeIds.length === 0) {
        setLoading(false);
        return;
      }

      const { data: picksData } = await supabase
        .from('picks')
        .select('*')
        .in('user_id', followeeIds)
        .order('submitted_at', { ascending: false })
        .limit(50);

      const { data: parlaysData } = await supabase
        .from('parlays')
        .select('*')
        .in('user_id', followeeIds)
        .order('submitted_at', { ascending: false })
        .limit(50);
      const parlaysList = (parlaysData as Parlay[]) || [];

      const parlayLegsMap = new Map<string, ParlayLeg[]>();
      for (const p of parlaysList) {
        const { data: legsData } = await supabase
          .from('parlay_legs')
          .select('*')
          .eq('parlay_id', p.id);
        parlayLegsMap.set(p.id, (legsData as ParlayLeg[]) || []);
      }

      const { data: profilesData } = await supabase
        .from('profiles')
        .select('user_id, avatar_url')
        .in('user_id', followeeIds);

      const avatarMap = new Map<string, string | null>();
      for (const p of (profilesData || []) as { user_id: string; avatar_url: string | null }[]) {
        avatarMap.set(p.user_id, p.avatar_url);
      }

      const enriched: FollowingPick[] = [
        ...((picksData as Pick[]) || []).map((p) => ({
          ...p,
          item_type: 'pick' as const,
          picker_avatar_url: avatarMap.get(p.user_id) || null,
        })),
        ...parlaysList.map((p) => ({
          ...parlayAsPick(p, parlayLegsMap.get(p.id) || []),
          item_type: 'parlay' as const,
          total_legs: p.total_legs,
          calculated_odds: p.calculated_odds,
          legs: parlayLegsMap.get(p.id),
          picker_avatar_url: avatarMap.get(p.user_id) || null,
        })),
      ].sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime());

      setPicks(enriched);

      if (enriched.length > 0 && session) {
        const pickIds = enriched.filter((e) => e.item_type === 'pick').map((p) => p.id);
        const parlayIds = enriched.filter((e) => e.item_type === 'parlay').map((p) => p.id);
        if (pickIds.length > 0) {
          const { data: unlocks } = await supabase
            .from('unlocked_picks')
            .select('pick_id')
            .eq('user_id', session.user.id)
            .in('pick_id', pickIds);
          setUnlockedPickIds(new Set(((unlocks as { pick_id: string }[]) || []).filter((u) => u.pick_id).map((u) => u.pick_id as string)));
        }
        if (parlayIds.length > 0) {
          const { data: parlayUnlocks } = await supabase
            .from('unlocked_picks')
            .select('parlay_id')
            .eq('user_id', session.user.id)
            .in('parlay_id', parlayIds);
          setUnlockedParlayIds(new Set(((parlayUnlocks as { parlay_id: string }[]) || []).filter((u) => u.parlay_id).map((u) => u.parlay_id as string)));
        }
      }

      setLoading(false);
    }
    loadData();
  }, [profile, session]);

  const searchUsers = useCallback(async (query: string) => {
    if (!query.trim() || !profile) {
      setSearchResults([]);
      setSearched(false);
      return;
    }
    setSearching(true);
    setSearched(true);
    const { data } = await supabase
      .from('profiles')
      .select('user_id, username, avatar_url, is_verified')
      .ilike('username', `%${query.trim()}%`)
      .neq('user_id', profile.user_id)
      .limit(20);
    setSearchResults((data as SearchUser[]) || []);
    setSearching(false);
  }, [profile]);

  async function handleToggleFollowFromSearch(userId: string) {
    if (!profile) return;
    setFollowLoadingId(userId);
    const isFollowed = followedIds.has(userId);
    if (isFollowed) {
      await supabase
        .from('follows')
        .delete()
        .eq('follower_id', profile.user_id)
        .eq('followee_id', userId);
      setFollowedIds((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
      setFollowingCount((c) => Math.max(0, c - 1));
    } else {
      await supabase
        .from('follows')
        .insert({ follower_id: profile.user_id, followee_id: userId });
      setFollowedIds((prev) => new Set(prev).add(userId));
      setFollowingCount((c) => c + 1);
    }
    setFollowLoadingId(null);
  }

  const canUnlock = !!creditAccount && creditAccount.credits_remaining > 0;

  async function handleUnlockPick(itemId: string, itemType: 'pick' | 'parlay' = 'pick') {
    if (!session || !canUnlock || !creditAccount) return;
    setUnlockingPickId(itemId);
    const { data, error } = await supabase.rpc('unlock_pick',
      itemType === 'parlay'
        ? { p_parlay_id: itemId }
        : { p_pick_id: itemId }
    );
    if (!error && data?.ok) {
      if (itemType === 'parlay') {
        setUnlockedParlayIds((prev) => new Set(prev).add(itemId));
      } else {
        setUnlockedPickIds((prev) => new Set(prev).add(itemId));
      }
      refreshCredits();
    } else if (error?.message?.includes('INSUFFICIENT_CREDITS')) {
      setUnlockError('You need a pick credit to unlock this.');
    } else if (error) {
      setUnlockError('Could not unlock this. Please try again.');
    }
    setUnlockingPickId(null);
  }

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Users className="text-gold-400" size={32} />
          <h1 className="font-display font-black text-4xl text-white">FOLLOWING</h1>
        </div>
        <p className="text-ink-300">
          Recent picks from the {followingCount} {followingCount === 1 ? 'handicapper' : 'handicappers'} you follow.
        </p>
      </div>

      {unlockError && (
        <div className="mb-6 p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{unlockError}</p>
        </div>
      )}

      {/* Find users to follow */}
      <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
        <h2 className="font-display font-black text-lg text-white mb-3 flex items-center gap-2">
          <UserPlus size={20} className="text-gold-400" />
          FIND HANDICAPPERS TO FOLLOW
        </h2>
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            type="text"
            value={userSearch}
            onChange={(e) => {
              setUserSearch(e.target.value);
              searchUsers(e.target.value);
            }}
            placeholder="Search by username..."
            className="w-full pl-9 pr-4 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
          />
        </div>

        {searching && (
          <div className="flex items-center justify-center py-6">
            <Loader2 size={20} className="text-gold-400 animate-spin" />
            <span className="ml-2 text-ink-400 text-sm">Searching...</span>
          </div>
        )}

        {!searching && searched && searchResults.length === 0 && userSearch.trim() && (
          <p className="text-center py-6 text-ink-400 text-sm">
            No users found matching "{userSearch}". Try a different search.
          </p>
        )}

        {!searching && searchResults.length > 0 && (
          <div className="space-y-1.5 max-h-72 overflow-y-auto scrollbar-thin">
            {searchResults.map((user) => {
              const isFollowed = followedIds.has(user.user_id);
              return (
                <div
                  key={user.user_id}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800 border border-ink-700"
                >
                  <Link
                    to={`/profile/${user.username}`}
                    className="flex items-center gap-3 flex-1 min-w-0"
                  >
                    <div className="w-9 h-9 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 overflow-hidden flex-shrink-0">
                      {user.avatar_url ? (
                        <img src={user.avatar_url} alt={user.username} className="w-full h-full object-cover" />
                      ) : (
                        user.username.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-sm text-white block truncate">
                        @{user.username}
                        {user.is_verified && <span className="ml-1 text-gold-400 text-xs">✓</span>}
                      </span>
                    </div>
                  </Link>
                  <button
                    onClick={() => handleToggleFollowFromSearch(user.user_id)}
                    disabled={followLoadingId === user.user_id}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-display font-bold transition-all flex-shrink-0 ${
                      isFollowed
                        ? 'bg-ink-700 text-ink-300 hover:bg-ink-600'
                        : 'bg-gradient-gold text-ink-950 hover:shadow-gold'
                    }`}
                  >
                    {followLoadingId === user.user_id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : isFollowed ? (
                      <><UserCheck size={14} /> FOLLOWING</>
                    ) : (
                      <><UserPlus size={14} /> FOLLOW</>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {!searching && !searched && (
          <p className="text-center py-4 text-ink-500 text-xs">
            Search for users by username to follow their picks.
          </p>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-ink-800 animate-pulse" />
          ))}
        </div>
      ) : followingCount === 0 ? (
        <div className="text-center py-12">
          <Users size={48} className="text-ink-600 mx-auto mb-4" />
          <h3 className="font-display font-black text-2xl text-white mb-2">No one followed yet</h3>
          <p className="text-ink-400 mb-6 max-w-md mx-auto">
            Search above to find handicappers, or browse the leaderboard.
          </p>
          <Link
            to="/leaderboard"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all duration-300"
          >
            <TrophyIcon />
            BROWSE LEADERBOARD
          </Link>
        </div>
      ) : picks.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-ink-400 text-lg">The people you follow haven't made any picks yet.</p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative mb-4">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter followed users' picks by username..."
              className="w-full pl-9 pr-4 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
            />
          </div>
          {picks.filter((pick) => pick.username.toLowerCase().includes(searchQuery.toLowerCase())).length === 0 ? (
            <div className="text-center py-12">
              <p className="text-ink-400">No picks found from users matching "{searchQuery}".</p>
            </div>
          ) : picks.filter((pick) => pick.username.toLowerCase().includes(searchQuery.toLowerCase())).map((pick) => (
            <div
              key={pick.id}
              className="flex items-center gap-4 p-4 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all duration-200 group"
            >
              <Link
                to={`/profile/${pick.username}`}
                className="flex items-center gap-4 flex-1 min-w-0"
              >
                <div className="w-10 h-10 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 overflow-hidden flex-shrink-0">
                  {pick.picker_avatar_url ? (
                    <img src={pick.picker_avatar_url} alt={pick.username} className="w-full h-full object-cover" />
                  ) : (
                    pick.username.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-display font-bold text-white text-sm group-hover:text-gold-400 transition-colors">
                      @{pick.username}
                    </span>
                    <span className="text-xs font-bold text-gold-400">{pick.sport_name}</span>
                    <span className="text-xs text-ink-500">W{pick.week}</span>
                  </div>
                  <div className="text-sm text-ink-300">
                    {pick.market} — {pick.away_team} vs {pick.home_team}
                    {unlockedPickIds.has(pick.id) && (
                      <span className="ml-2 text-white font-bold">{pick.selection} {pick.line}</span>
                    )}
                    {pick.units && pick.units > 1 && (
                      <span className="ml-2 text-gold-400 font-bold">{pick.units}u</span>
                    )}
                  </div>
                  <div className="text-xs text-ink-500 mt-0.5">
                    {new Date(pick.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </div>
                </div>
              </Link>
              <div className="flex items-center gap-3 flex-shrink-0">
                {unlockedPickIds.has(pick.id) ? (
                  <span className="flex items-center gap-1 text-xs text-success-500 font-semibold">
                    <Check size={12} />
                    UNLOCKED
                  </span>
                ) : canUnlock ? (
                  <button
                    onClick={() => handleUnlockPick(pick.id)}
                    disabled={unlockingPickId === pick.id}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-gold text-ink-950 text-xs font-display font-bold hover:shadow-gold transition-all disabled:opacity-50"
                  >
                    {unlockingPickId === pick.id ? (
                      <><Loader2 size={14} className="animate-spin" /> UNLOCKING...</>
                    ) : (
                      <><Unlock size={14} /> UNLOCK</>
                    )}
                  </button>
                ) : (
                  <Link
                    to="/membership"
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-error-500/20 border border-error-500/30 text-error-500 text-xs font-display font-bold hover:bg-error-500/30 transition-all"
                  >
                    <Unlock size={14} /> UPGRADE
                  </Link>
                )}
                <span className={`text-xs font-bold px-2.5 py-1 rounded ${
                  pick.result === 'WIN' ? 'bg-success-500/20 text-success-500' :
                  pick.result === 'LOSS' ? 'bg-error-500/20 text-error-500' :
                  pick.result === 'PUSH' ? 'bg-warning-500/20 text-warning-500' :
                  'bg-ink-700 text-ink-400'
                }`}>
                  {pick.result === 'pending' ? 'PENDING' : pick.result}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TrophyIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  );
}
