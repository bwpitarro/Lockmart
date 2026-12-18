import { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Instagram, Twitter, Lock, Check, ChevronLeft, ChevronRight, Camera, Loader2, UserPlus, UserCheck, Unlock, Layers, Sparkles, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import SubscribeModal from '@/components/SubscribeModal';
import CreatorOnboardingModal from '@/components/CreatorOnboardingModal';
import CreatorPromoKit from '@/components/CreatorPromoKit';
import CreatorPerformanceSummary from '@/components/CreatorPerformanceSummary';
import CreatorPerformanceBreakdown from '@/components/CreatorPerformanceBreakdown';
import type { CreatorProfile } from '@/types';
import type { Profile, Pick, PickRecord, Parlay, ParlayLeg, FeedItem } from '@/types';
import { calculateRecord, formatRecord, formatWinPct, calculateStreak, calculateUnits, calculateVolumeBonus, formatUnits, parlayAsPick, formatCurrency } from '@/lib/utils';

export default function ProfilePage() {
  const { username } = useParams<{ username: string }>();
  const { profile: myProfile, refreshProfile, creditAccount, refreshCredits, refreshSubscriptions, isSubscribedTo } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [picks, setPicks] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSport, setSelectedSport] = useState('all');
  const [selectedSeason, setSelectedSeason] = useState('all');
  const [selectedWeek, setSelectedWeek] = useState<number | 'all'>('all');
  const [resultFilter, setResultFilter] = useState('all');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followActionLoading, setFollowActionLoading] = useState(false);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [unlockedPickIds, setUnlockedPickIds] = useState<Map<string, number>>(new Map());
  const [unlockedParlayIds, setUnlockedParlayIds] = useState<Set<string>>(new Set());
  const [unlockingPickId, setUnlockingPickId] = useState<string | null>(null);
  const [alreadyUnlockedId, setAlreadyUnlockedId] = useState<string | null>(null);
  const [unlockError, setUnlockError] = useState('');
  const [showSubscribe, setShowSubscribe] = useState(false);
  const [editingCreator, setEditingCreator] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [creatorProfileData, setCreatorProfileData] = useState<CreatorProfile | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editBio, setEditBio] = useState('');
  const [savingCreator, setSavingCreator] = useState(false);
  const [creatorError, setCreatorError] = useState('');

  useEffect(() => {
    async function loadData() {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('*')
        .eq('username', username)
        .maybeSingle();

      setProfile(profileData as Profile | null);

      if (profileData) {
        const { data: picksData } = await supabase
          .from('picks')
          .select('*')
          .eq('user_id', profileData.user_id);
        const { data: parlaysData } = await supabase
          .from('parlays')
          .select('*')
          .eq('user_id', profileData.user_id)
          .order('submitted_at', { ascending: false });
        const parlaysList = (parlaysData as Parlay[]) || [];

        // One batched fetch for all parlay legs — previously one query per parlay
        const parlayLegsMap = new Map<string, ParlayLeg[]>();
        if (parlaysList.length > 0) {
          const { data: allLegs } = await supabase
            .from('parlay_legs')
            .select('*')
            .in('parlay_id', parlaysList.map((p) => p.id));
          for (const leg of (allLegs as ParlayLeg[]) || []) {
            const legs = parlayLegsMap.get(leg.parlay_id) || [];
            legs.push(leg);
            parlayLegsMap.set(leg.parlay_id, legs);
          }
        }

        const parlayPicks = parlaysList.map((p) => parlayAsPick(p, parlayLegsMap.get(p.id) || []));
        const allFeedItems: FeedItem[] = [
          ...((picksData as Pick[]) || []).map((p) => ({ ...p, item_type: 'pick' as const })),
          ...parlayPicks.map((p) => ({ ...p, item_type: 'parlay' as const, total_legs: parlaysList.find((pl) => pl.id === p.id)?.total_legs, calculated_odds: parlaysList.find((pl) => pl.id === p.id)?.calculated_odds, legs: parlayLegsMap.get(p.id) })),
        ];
        setPicks(allFeedItems);

        if (myProfile && myProfile.user_id !== profileData.user_id) {
          const pickIds = allFeedItems.filter((f) => f.item_type === 'pick').map((p) => p.id);
          const parlayIds = allFeedItems.filter((f) => f.item_type === 'parlay').map((p) => p.id);
          if (pickIds.length > 0) {
            const { data: unlocks } = await supabase
              .from('unlocked_picks')
              .select('pick_id')
              .eq('user_id', myProfile.user_id)
              .in('pick_id', pickIds);
            const unlockMap = new Map<string, number>();
            for (const u of (unlocks as { pick_id: string }[]) || []) {
              if (u.pick_id) {
                unlockMap.set(u.pick_id, (unlockMap.get(u.pick_id) || 0) + 1);
              }
            }
            setUnlockedPickIds(unlockMap);
          }
          if (parlayIds.length > 0) {
            const { data: parlayUnlocks } = await supabase
              .from('unlocked_picks')
              .select('parlay_id')
              .eq('user_id', myProfile.user_id)
              .in('parlay_id', parlayIds);
            setUnlockedParlayIds(new Set(((parlayUnlocks as { parlay_id: string }[]) || []).filter((u) => u.parlay_id).map((u) => u.parlay_id as string)));
          }
        }

        const { count: fCount } = await supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('followee_id', profileData.user_id);
        setFollowersCount(fCount || 0);

        const { count: fingCount } = await supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('follower_id', profileData.user_id);
        setFollowingCount(fingCount || 0);

        if (myProfile && myProfile.user_id !== profileData.user_id) {
          const { data: existingFollow } = await supabase
            .from('follows')
            .select('id')
            .eq('follower_id', myProfile.user_id)
            .eq('followee_id', profileData.user_id)
            .maybeSingle();
          setIsFollowing(!!existingFollow);
        }
      }
      setLoading(false);
    }
    if (username) loadData();
  }, [username]);

  const seasons = useMemo(() => [...new Set(picks.map((p) => p.season.toString()))].sort().reverse(), [picks]);
  const weeks = useMemo(() => {
    const filtered = picks.filter((p) =>
      (selectedSport === 'all' || p.sport_key === selectedSport) &&
      (selectedSeason === 'all' || p.season.toString() === selectedSeason)
    );
    return [...new Set(filtered.map((p) => p.week))].sort((a, b) => b - a);
  }, [picks, selectedSport, selectedSeason]);

  const filteredPicks = useMemo(() => {
    return picks.filter((p) => {
      if (selectedSport !== 'all' && p.sport_key !== selectedSport) return false;
      if (selectedSeason !== 'all' && p.season.toString() !== selectedSeason) return false;
      if (selectedWeek !== 'all' && p.week !== selectedWeek) return false;
      if (resultFilter === 'wins' && p.result !== 'WIN') return false;
      if (resultFilter === 'losses' && p.result !== 'LOSS') return false;
      if (resultFilter === 'pushes' && p.result !== 'PUSH') return false;
      return true;
    });
  }, [picks, selectedSport, selectedSeason, selectedWeek, resultFilter]);

  const overallRecord = calculateRecord(picks);
  const streak = calculateStreak(picks);
  const units = calculateUnits(picks);
  const volumeBonus = calculateVolumeBonus(overallRecord.total);
  const score = units + volumeBonus;

  const sportRecords = useMemo(() => {
    const sportMap = new Map<string, FeedItem[]>();
    for (const pick of picks) {
      const existing = sportMap.get(pick.sport_name) || [];
      existing.push(pick);
      sportMap.set(pick.sport_name, existing);
    }
    const records: { sport: string; record: PickRecord }[] = [];
    for (const [sport, sportPicks] of sportMap) {
      records.push({ sport, record: calculateRecord(sportPicks) });
    }
    return records.sort((a, b) => b.record.wins - a.record.wins);
  }, [picks]);

  const weeklyRecord = calculateRecord(filteredPicks.filter((p) => selectedWeek !== 'all' ? p.week === selectedWeek : true));

  const isOwnProfile = myProfile && profile && myProfile.user_id === profile.user_id;
  const isSubscribed = myProfile && profile ? isSubscribedTo(profile.user_id) : false;

  const canViewPicks = isOwnProfile || isSubscribed || (!!creditAccount && creditAccount.credits_remaining > 0);
  const canUnlock = !isOwnProfile && !isSubscribed && !!creditAccount && creditAccount.credits_remaining > 0;

  async function handleUnlockPick(itemId: string, itemType: 'pick' | 'parlay') {
    if (!myProfile || !canUnlock || !creditAccount) return;
    setUnlockingPickId(itemId);
    setUnlockError('');
    const { data, error } = await supabase.rpc('unlock_pick',
      itemType === 'parlay'
        ? { p_parlay_id: itemId }
        : { p_pick_id: itemId }
    );
    if (!error && data?.ok) {
      if (itemType === 'parlay') {
        setUnlockedParlayIds((prev) => new Set(prev).add(itemId));
      } else {
        setUnlockedPickIds((prev) => {
          const next = new Map(prev);
          next.set(itemId, (next.get(itemId) || 0) + 1);
          return next;
        });
      }
      refreshCredits();
    } else if (error?.message?.includes('ALREADY_UNLOCKED') || error?.code === '23505') {
      if (itemType === 'parlay') {
        setUnlockedParlayIds((prev) => new Set(prev).add(itemId));
      } else {
        setUnlockedPickIds((prev) => {
          const next = new Map(prev);
          if (!next.has(itemId)) next.set(itemId, 1);
          return next;
        });
      }
      setAlreadyUnlockedId(itemId);
      setTimeout(() => setAlreadyUnlockedId(null), 3000);
    } else if (error) {
      setUnlockError(
        error.message.includes('INSUFFICIENT_CREDITS')
          ? 'You need a pick credit to unlock this.'
          : 'Could not unlock this. Please try again.'
      );
    }
    setUnlockingPickId(null);
  }

  async function handleToggleFollow() {
    if (!myProfile || !profile) return;
    setFollowActionLoading(true);
    try {
      if (isFollowing) {
        await supabase
          .from('follows')
          .delete()
          .eq('follower_id', myProfile.user_id)
          .eq('followee_id', profile.user_id);
        setIsFollowing(false);
        setFollowersCount((c) => Math.max(0, c - 1));
      } else {
        await supabase
          .from('follows')
          .insert({ follower_id: myProfile.user_id, followee_id: profile.user_id });
        setIsFollowing(true);
        setFollowersCount((c) => c + 1);
      }
    } catch {
      setUnlockError('Could not update follow status. Please try again.');
    } finally {
      setFollowActionLoading(false);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !profile || !myProfile) return;

    if (file.size > 2 * 1024 * 1024) {
      setUploadError('Image must be under 2MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setUploadError('Only JPG, PNG, WebP, and GIF files are allowed.');
      return;
    }

    setUploading(true);
    setUploadError('');

    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const filePath = `${myProfile.user_id}/avatar.${ext}`;

      const { error: upErr } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, { upsert: true });

      if (upErr) throw upErr;

      const { data: urlData } = supabase.storage
        .from('avatars')
        .getPublicUrl(filePath);

      const avatarUrl = `${urlData.publicUrl}?t=${Date.now()}`;

      const { error: dbErr } = await supabase
        .from('profiles')
        .update({ avatar_url: avatarUrl })
        .eq('user_id', myProfile.user_id);

      if (dbErr) throw dbErr;

      setProfile({ ...profile, avatar_url: avatarUrl });
      await refreshProfile();
    } catch {
      setUploadError('Failed to upload image. Please try a smaller file.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function startEditCreator() {
    if (!profile) return;
    if (!profile.is_creator_enabled) {
      setShowOnboarding(true);
      return;
    }
    setEditPrice(String(profile.subscription_price));
    setEditBio(profile.subscription_bio || '');
    setEditingCreator(true);
  }

  async function handleSaveCreator() {
    if (!myProfile || !profile) return;
    setSavingCreator(true);
    setCreatorError('');
    const price = parseFloat(editPrice);
    if (isNaN(price) || price < 0.99 || price > 999) {
      setCreatorError('Enter a price between $0.99 and $999.');
      setSavingCreator(false);
      return;
    }
    const { error } = await supabase
      .from('profiles')
      .update({
        subscription_price: price,
        subscription_bio: editBio,
        is_creator_enabled: true,
      })
      .eq('user_id', myProfile.user_id);

    if (error) {
      setCreatorError('Could not save your creator settings. Please try again.');
      setSavingCreator(false);
      return;
    }
    setProfile({ ...profile, subscription_price: price, subscription_bio: editBio, is_creator_enabled: true });
    await refreshProfile();
    setSavingCreator(false);
    setEditingCreator(false);
  }

  async function handleDisableCreator() {
    if (!myProfile || !profile) return;
    setSavingCreator(true);
    setCreatorError('');
    const { error } = await supabase
      .from('profiles')
      .update({ is_creator_enabled: false })
      .eq('user_id', myProfile.user_id);

    if (error) {
      setCreatorError('Could not disable creator subscriptions. Please try again.');
      setSavingCreator(false);
      return;
    }
    setProfile({ ...profile, is_creator_enabled: false });
    await refreshProfile();
    setSavingCreator(false);
    setEditingCreator(false);
  }

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-5xl mx-auto">
        <div className="h-48 rounded-2xl bg-ink-800 animate-pulse mb-6" />
        <div className="h-32 rounded-2xl bg-ink-800 animate-pulse" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="p-6 lg:p-8 max-w-5xl mx-auto text-center py-20">
        <p className="text-ink-400 text-lg">User not found.</p>
        <Link to="/leaderboard" className="mt-4 inline-block text-gold-400 font-semibold">Back to Leaderboard</Link>
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      {/* Profile Header */}
      <div className="mb-8 p-6 rounded-2xl bg-gradient-card border border-ink-700">
        <div className="flex flex-col md:flex-row items-start gap-6">
          <div className="relative flex-shrink-0">
            <div className="w-24 h-24 rounded-2xl bg-gradient-gold flex items-center justify-center font-display font-black text-4xl text-ink-950 overflow-hidden">
              {profile.avatar_url ? (
                <img src={profile.avatar_url} alt={profile.username} className="w-full h-full object-cover" />
              ) : (
                profile.username.charAt(0).toUpperCase()
              )}
            </div>
            {isOwnProfile && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="absolute -bottom-2 -right-2 w-9 h-9 rounded-full bg-ink-800 border border-ink-600 flex items-center justify-center hover:border-gold-400/50 hover:bg-ink-700 transition-all disabled:opacity-50"
                  title="Upload profile photo"
                >
                  {uploading ? (
                    <Loader2 size={16} className="text-gold-400 animate-spin" />
                  ) : (
                    <Camera size={16} className="text-gold-400" />
                  )}
                </button>
              </>
            )}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-2">
              <h1 className="font-display font-black text-3xl text-white">@{profile.username}</h1>
              {profile.is_verified && (
                <span className="text-gold-400 text-xl"><Check size={22} /></span>
              )}
            </div>
            <p className="text-ink-300 mb-2">{profile.bio || 'No bio yet.'}</p>
            {uploadError && (
              <p className="text-sm text-error-500 mb-2">{uploadError}</p>
            )}
            {unlockError && (
              <p className="text-sm text-error-500 mb-2">{unlockError}</p>
            )}
            {isOwnProfile && (
              <p className="text-xs text-ink-500 mb-3">Click the camera icon to upload a profile photo (JPG, PNG, WebP, or GIF, max 2MB).</p>
            )}
            <div className="flex flex-wrap gap-3">
              {profile.instagram_connected && (
                <a href={`https://instagram.com/${profile.instagram_handle}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-ink-300 hover:text-gold-400 transition-colors">
                  <Instagram size={16} className="text-gold-400" />
                  {profile.instagram_handle ? `@${profile.instagram_handle}` : 'Instagram'}
                  <Check size={12} className="text-success-500" />
                </a>
              )}
              {profile.x_connected && (
                <a href={`https://x.com/${profile.x_handle}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-ink-300 hover:text-gold-400 transition-colors">
                  <Twitter size={16} className="text-gold-400" />
                  {profile.x_handle ? `@${profile.x_handle}` : 'X'}
                  <Check size={12} className="text-success-500" />
                </a>
              )}
            </div>
            <div className="flex items-center gap-6 mt-4">
              <div className="flex items-center gap-1.5">
                <span className="font-display font-black text-lg text-white">{followingCount}</span>
                <span className="text-xs text-ink-400">Following</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-display font-black text-lg text-white">{followersCount}</span>
                <span className="text-xs text-ink-400">Followers</span>
              </div>
            </div>
          </div>
          {!isOwnProfile && myProfile && (
            <button
              onClick={handleToggleFollow}
              disabled={followActionLoading}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-display font-bold text-sm transition-all duration-200 disabled:opacity-50 ${
                isFollowing
                  ? 'bg-ink-800 border border-ink-600 text-ink-300 hover:border-error-500/40 hover:text-error-500'
                  : 'bg-gradient-gold text-ink-950 hover:shadow-gold'
              }`}
            >
              {followActionLoading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : isFollowing ? (
                <>
                  <UserCheck size={16} />
                  Following
                </>
              ) : (
                <>
                  <UserPlus size={16} />
                  Follow
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Subscribe Card */}
      {!isOwnProfile && profile.is_creator_enabled && (
        <div className="mb-8 p-5 rounded-2xl bg-gradient-to-r from-gold-400/10 to-transparent border border-gold-400/30">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Sparkles size={18} className="text-gold-400" />
                <span className="font-display font-black text-lg text-white">SUBSCRIBE TO @{profile.username}</span>
              </div>
              {profile.subscription_bio && (
                <p className="text-sm text-ink-300 max-w-lg">{profile.subscription_bio}</p>
              )}
              <p className="text-sm text-gold-400 font-semibold mt-1">{formatCurrency(Number(profile.subscription_price))}/month — unlock ALL picks & parlays</p>
            </div>
            {isSubscribed ? (
              <div className="flex items-center gap-2 px-5 py-3 rounded-xl bg-success-500/20 border border-success-500/30 text-success-500 font-display font-bold text-sm">
                <Check size={18} /> SUBSCRIBED
              </div>
            ) : (
              <button
                onClick={() => setShowSubscribe(true)}
                className="flex-shrink-0 px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all"
              >
                SUBSCRIBE FOR {formatCurrency(Number(profile.subscription_price))}/MO
              </button>
            )}
          </div>
        </div>
      )}

      {/* Creator Onboarding (own profile, first-time) */}
      {isOwnProfile && !profile.is_creator_enabled && (
        <div className="mb-8 p-5 rounded-2xl bg-gradient-to-r from-gold-400/10 to-transparent border border-gold-400/30">
          <div className="flex flex-col sm:flex-row items-start sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Sparkles size={18} className="text-gold-400" />
                <span className="font-display font-black text-lg text-white">BECOME A LOCKMART CREATOR</span>
              </div>
              <p className="text-sm text-ink-300 max-w-lg">
                Earn <span className="text-gold-400 font-bold">$0.50</span> every time a fan unlocks one of your picks, and keep{' '}
                <span className="text-gold-400 font-bold">80%</span> of your monthly subscription revenue after Stripe fees.
                Earnings accumulate until you request an eligible withdrawal.
              </p>
              <ul className="mt-2 space-y-1">
                <li className="text-xs text-ink-400 flex items-center gap-1.5"><Check size={12} className="text-success-500" /> Set your monthly price</li>
                <li className="text-xs text-ink-400 flex items-center gap-1.5"><Check size={12} className="text-success-500" /> Add your display name, sports specialties & social links</li>
                <li className="text-xs text-ink-400 flex items-center gap-1.5"><Check size={12} className="text-success-500" /> Lock picks and get paid on every unlock</li>
              </ul>
            </div>
            <button
              onClick={() => setShowOnboarding(true)}
              className="flex-shrink-0 px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all"
            >
              START EARNING
            </button>
          </div>
        </div>
      )}

      {/* Creator Settings (own profile) */}
      {isOwnProfile && (
        <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Sparkles size={18} className="text-gold-400" />
              <h3 className="font-display font-bold text-white">CREATOR SUBSCRIPTIONS</h3>
            </div>
            {profile.is_creator_enabled ? (
              <button
                onClick={startEditCreator}
                className="text-sm font-semibold text-gold-400 hover:text-gold-300 transition-colors"
              >
                MANAGE
              </button>
            ) : (
              <button
                onClick={startEditCreator}
                className="px-4 py-2 rounded-lg bg-gradient-gold text-ink-950 text-sm font-display font-bold hover:shadow-gold transition-all"
              >
                ENABLE
              </button>
            )}
          </div>
          {profile.is_creator_enabled ? (
            <div className="flex items-center gap-4">
              <div className="px-4 py-2 rounded-lg bg-ink-800/50">
                <span className="text-xs text-ink-400 font-semibold uppercase">Your Price</span>
                <div className="font-display font-black text-xl text-gold-400">{formatCurrency(Number(profile.subscription_price))}/mo</div>
              </div>
              <div className="px-4 py-2 rounded-lg bg-ink-800/50">
                <span className="text-xs text-ink-400 font-semibold uppercase">You Keep</span>
                <div className="font-display font-black text-xl text-success-500">80%</div>
              </div>
              <div className="px-4 py-2 rounded-lg bg-ink-800/50">
                <span className="text-xs text-ink-400 font-semibold uppercase">Platform Fee</span>
                <div className="font-display font-black text-xl text-ink-300">20%</div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-400">Enable subscriptions to let fans unlock all your picks for a monthly fee. You set the price, you keep 80%.</p>
          )}
        </div>
      )}

      {/* Promotion Kit (own profile, active creators) */}
      {isOwnProfile && profile.is_creator_enabled && <CreatorPerformanceSummary />}
      {isOwnProfile && profile.is_creator_enabled && <CreatorPerformanceBreakdown />}
      {isOwnProfile && profile.is_creator_enabled && <CreatorPromoKit />}

      {/* Performance Stats */}
      <div className="mb-8">
        <h2 className="font-display font-black text-2xl text-white mb-4">PERFORMANCE</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
          <StatCard label="Overall Record" value={formatRecord(overallRecord)} />
          <StatCard label="Win Percentage" value={formatWinPct(overallRecord.winPercentage)} accent />
          <StatCard label="Total Picks" value={String(overallRecord.total)} />
          <StatCard label="Wins" value={String(overallRecord.wins)} success />
          <StatCard label="Losses" value={String(overallRecord.losses)} error />
          <StatCard label="Pushes" value={String(overallRecord.pushes)} />
          <StatCard label="Current Streak" value={streak.streak > 0 ? `${streak.streak}${streak.type}` : '—'} success={streak.type === 'W'} error={streak.type === 'L'} />
          <StatCard label="Best Streak" value={String(streak.streak)} />
          <StatCard label="Units" value={`${formatUnits(units)}u`} success={units > 0} error={units < 0} />
          <StatCard label="Volume Bonus" value={`+${volumeBonus.toFixed(1)}`} />
          <StatCard label="Score" value={formatUnits(score)} accent />
        </div>
      </div>

      {/* Sport-Specific Records */}
      {sportRecords.length > 0 && (
        <div className="mb-8">
          <h2 className="font-display font-black text-xl text-white mb-3">SPORT RECORDS</h2>
          <div className="flex flex-wrap gap-3">
            {sportRecords.map(({ sport, record }) => (
              <div key={sport} className="px-4 py-3 rounded-xl bg-gradient-card border border-ink-700">
                <div className="text-xs font-bold text-gold-400 mb-1">{sport}</div>
                <div className="font-display font-bold text-white">{formatRecord(record)} — {formatWinPct(record.winPercentage)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Weekly Pick History */}
      <div>
        <h2 className="font-display font-black text-2xl text-white mb-4">PICK HISTORY</h2>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 mb-4">
          <select value={selectedSport} onChange={(e) => setSelectedSport(e.target.value)} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
            <option value="all">All Sports</option>
            <option value="nfl">NFL</option>
            <option value="ncaa">NCAA</option>
            <option value="nba">NBA</option>
            <option value="mlb">MLB</option>
            <option value="nhl">NHL</option>
          </select>
          <select value={selectedSeason} onChange={(e) => { setSelectedSeason(e.target.value); setSelectedWeek('all'); }} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
            <option value="all">All Seasons</option>
            {seasons.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={selectedWeek} onChange={(e) => setSelectedWeek(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
            <option value="all">All Weeks</option>
            {weeks.map((w) => <option key={w} value={w}>Week {w}</option>)}
          </select>
          <select value={resultFilter} onChange={(e) => setResultFilter(e.target.value)} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
            <option value="all">All Results</option>
            <option value="wins">Wins</option>
            <option value="losses">Losses</option>
            <option value="pushes">Pushes</option>
          </select>
        </div>

        {/* Week header */}
        {selectedWeek !== 'all' && (
          <div className="mb-3 flex items-center justify-between">
            <div className="font-display font-bold text-lg text-white">
              {selectedSeason !== 'all' ? `${selectedSeason} ` : ''}
              {selectedSport !== 'all' ? `${selectedSport.toUpperCase()} ` : ''}
              WEEK {selectedWeek}
            </div>
            <div className="text-sm text-gold-400 font-bold">
              Record: {formatRecord(weeklyRecord)}
            </div>
          </div>
        )}

        {/* Pick list */}
        {filteredPicks.length === 0 ? (
          <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
            <p className="text-ink-400">No picks found for these filters.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredPicks
              .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
              .map((pick) => (
              <div key={pick.id} className="flex items-center justify-between p-4 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/20 transition-all">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    {pick.item_type === 'parlay' && <Layers size={14} className="text-gold-400" />}
                    <span className="text-xs font-bold text-gold-400">{pick.sport_name}</span>
                    <span className="text-xs text-ink-500">W{pick.week}</span>
                    {pick.item_type === 'parlay' && pick.total_legs && (
                      <span className="text-xs font-bold text-gold-400/70">{pick.total_legs} legs</span>
                    )}
                  </div>
                  <div className="font-semibold text-white text-sm">
                    {pick.item_type === 'parlay'
                      ? `${pick.total_legs}-Leg Parlay`
                      : `${pick.away_team} vs ${pick.home_team}`}
                  </div>
                  {pick.item_type === 'parlay' && pick.legs && (
                    <div className="text-xs text-ink-400 mt-0.5 space-y-0.5">
                      {pick.legs.slice(0, 2).map((leg, i) => (
                        <div key={leg.id} className="truncate">
                          {i + 1}. {leg.selection} {leg.line} — {leg.away_team} vs {leg.home_team}
                        </div>
                      ))}
                      {pick.legs.length > 2 && <div className="text-ink-500">+{pick.legs.length - 2} more</div>}
                    </div>
                  )}
                  {pick.item_type === 'pick' && (
                    <div className="text-xs text-ink-400 mt-0.5">
                      {pick.market} — Submitted {new Date(pick.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      {pick.units && pick.units > 1 && <span className="ml-2 text-gold-400 font-bold">{pick.units}u</span>}
                    </div>
                  )}
                  {pick.item_type === 'parlay' && (
                    <div className="text-xs text-ink-400 mt-0.5">
                      Submitted {new Date(pick.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3 ml-4">
                  {isOwnProfile || isSubscribed ? (
                    <div className="text-right">
                      <div className="font-bold text-gold-400 text-sm">
                        {pick.item_type === 'parlay' ? pick.odds : `${pick.selection} ${pick.line}`}
                      </div>
                      {isOwnProfile && pick.item_type === 'pick' && unlockedPickIds.has(pick.id) && (
                        <div className="flex items-center gap-0.5 text-xs text-gold-400 font-bold justify-end mt-0.5">
                          <Unlock size={10} />
                          {unlockedPickIds.get(pick.id)} unlock{(unlockedPickIds.get(pick.id) || 0) !== 1 ? 's' : ''}
                        </div>
                      )}
                      {isSubscribed && (
                        <div className="flex items-center gap-1 text-xs text-success-500 font-semibold justify-end mt-0.5">
                          <Sparkles size={10} /> SUBSCRIBED
                        </div>
                      )}
                    </div>
                  ) : (pick.item_type === 'parlay' ? unlockedParlayIds.has(pick.id) : unlockedPickIds.has(pick.id)) ? (
                    <div className="text-right">
                      <div className="font-bold text-white text-sm">
                        {pick.item_type === 'parlay'
                          ? pick.legs?.map((leg) => `${leg.selection} ${leg.line}`).join(' · ')
                          : `${pick.selection} ${pick.line}`}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-success-500 font-semibold justify-end">
                        <Check size={12} />
                        {alreadyUnlockedId === pick.id ? 'ALREADY UNLOCKED' : 'UNLOCKED'}
                      </div>
                    </div>
                  ) : canUnlock ? (
                    <button
                      onClick={() => handleUnlockPick(pick.id, pick.item_type)}
                      disabled={unlockingPickId === pick.id}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-gold text-ink-950 text-xs font-display font-bold hover:shadow-gold transition-all disabled:opacity-50"
                    >
                      {unlockingPickId === pick.id ? (
                        <><Loader2 size={14} className="animate-spin" /> UNLOCKING...</>
                      ) : (
                        <><Unlock size={14} /> UNLOCK</>
                      )}
                    </button>
                  ) : profile.is_creator_enabled ? (
                    <button
                      onClick={() => setShowSubscribe(true)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-gold text-ink-950 text-xs font-display font-bold hover:shadow-gold transition-all"
                    >
                      <Sparkles size={14} /> SUBSCRIBE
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

      {/* Subscribe Modal */}
      {showSubscribe && profile && !isOwnProfile && (
        <SubscribeModal
          creator={profile}
          onClose={() => setShowSubscribe(false)}
          onSubscribed={() => { setShowSubscribe(false); refreshSubscriptions(); }}
        />
      )}

      {/* Creator Onboarding Modal */}
      {showOnboarding && (
        <CreatorOnboardingModal
          onClose={() => setShowOnboarding(false)}
          onSaved={(cp: CreatorProfile) => {
            setCreatorProfileData(cp);
            setShowOnboarding(false);
            if (profile && !profile.is_creator_enabled) {
              supabase
                .from('profiles')
                .update({ is_creator_enabled: true })
                .eq('user_id', myProfile?.user_id || '')
                .then(({ error: enableError }) => {
                  if (!enableError && profile) {
                    setProfile({ ...profile, is_creator_enabled: true });
                    setEditPrice(String(profile.subscription_price));
                    setEditBio(profile.subscription_bio || '');
                    setEditingCreator(true);
                  }
                });
            } else {
              setEditingCreator(true);
            }
          }}
        />
      )}

      {/* Creator Settings Modal */}
      {editingCreator && profile && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-ink-950/80 backdrop-blur-sm animate-fade-in" onClick={() => setEditingCreator(false)}>
          <div className="w-full max-w-md rounded-2xl bg-gradient-card border border-gold-400/30 shadow-2xl animate-slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center justify-between mb-6">
                <h2 className="font-display font-black text-xl text-white">CREATOR SETTINGS</h2>
                <button onClick={() => setEditingCreator(false)} className="p-1.5 rounded-lg text-ink-400 hover:text-white hover:bg-ink-800 transition-all">
                  <X size={20} />
                </button>
              </div>

              {creatorError && (
                <div className="mb-4 p-3 rounded-lg bg-error-500/10 border border-error-500/20">
                  <p className="text-sm text-error-500">{creatorError}</p>
                </div>
              )}

              <div className="mb-4">
                <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Monthly Subscription Price ($)</label>
                <input
                  type="number"
                  min="0.99"
                  max="999"
                  step="0.01"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-lg font-bold focus:border-gold-400 focus:outline-none"
                />
                <p className="mt-1 text-xs text-ink-500">You keep 80% · Platform fee is 20%</p>
              </div>

              <div className="mb-6">
                <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Promo Bio (shown on subscribe card)</label>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  rows={3}
                  maxLength={200}
                  placeholder="Tell fans why they should subscribe to your picks..."
                  className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none resize-none"
                />
              </div>

              <div className="flex gap-3">
                <button
                  onClick={handleSaveCreator}
                  disabled={savingCreator}
                  className="flex-1 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-50"
                >
                  {savingCreator ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'SAVE'}
                </button>
                {profile.is_creator_enabled && (
                  <button
                    onClick={handleDisableCreator}
                    disabled={savingCreator}
                    className="px-4 py-3 rounded-xl bg-ink-800 border border-error-500/30 text-error-500 font-semibold text-sm hover:bg-error-500/10 transition-all disabled:opacity-50"
                  >
                    DISABLE
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, accent, success, error }: { label: string; value: string; accent?: boolean; success?: boolean; error?: boolean }) {
  return (
    <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
      <div className="text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1">{label}</div>
      <div className={`font-display font-black text-xl ${accent ? 'text-gold-400' : success ? 'text-success-500' : error ? 'text-error-500' : 'text-white'}`}>
        {value}
      </div>
    </div>
  );
}
