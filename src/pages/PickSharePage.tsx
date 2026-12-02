import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Lock, Check, ArrowRight, AlertTriangle, Unlock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Pick, Game, Profile } from '@/types';
import { calculateRecord, formatRecord, formatWinPct } from '@/lib/utils';

export default function PickSharePage() {
  const { pickId } = useParams<{ pickId: string }>();
  const { session, profile, creditAccount, refreshCredits } = useAuth();
  const [pick, setPick] = useState<Pick | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [pickProfile, setPickProfile] = useState<Profile | null>(null);
  const [userPicks, setUserPicks] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [unlockCount, setUnlockCount] = useState(0);

  useEffect(() => {
    async function loadData() {
      const { data: pickData } = await supabase
        .from('picks')
        .select('*')
        .eq('id', pickId)
        .maybeSingle();

      const pickRecord = pickData as Pick | null;
      setPick(pickRecord);

      if (pickRecord) {
        const [gameRes, profileRes, userPicksRes] = await Promise.all([
          supabase.from('games').select('*').eq('id', pickRecord.game_id).maybeSingle(),
          supabase.from('profiles').select('*').eq('user_id', pickRecord.user_id).maybeSingle(),
          supabase.from('picks').select('*').eq('user_id', pickRecord.user_id),
        ]);

        setGame(gameRes.data as Game | null);
        setPickProfile(profileRes.data as Profile | null);
        setUserPicks((userPicksRes.data as Pick[]) || []);

        if (session) {
          const { data: unlockData } = await supabase
            .from('unlocked_picks')
            .select('id')
            .eq('user_id', session.user.id)
            .eq('pick_id', pickRecord.id)
            .maybeSingle();
          setUnlocked(!!unlockData);
        }

        const { count: pickUnlockCount } = await supabase
          .from('unlocked_picks')
          .select('id', { count: 'exact', head: true })
          .eq('pick_id', pickRecord.id);
        setUnlockCount(pickUnlockCount || 0);
      }
      setLoading(false);
    }
    if (pickId) loadData();
  }, [pickId, session]);

  const canUnlock = !!creditAccount && creditAccount.credits_remaining > 0;

  async function handleUnlock() {
    if (!session || !pick || !canUnlock || !creditAccount) return;
    const { data, error } = await supabase.rpc('unlock_pick', { p_pick_id: pick.id });
    if (!error && data?.ok) {
      setUnlocked(true);
      refreshCredits();
    } else if (error?.message?.includes('ALREADY_UNLOCKED')) {
      setUnlocked(true);
    } else if (error) {
      setUnlockError(
        error.message.includes('INSUFFICIENT_CREDITS')
          ? 'You need a pick credit to unlock this pick.'
          : 'Could not unlock this pick. Please try again.'
      );
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center">
        <div className="w-12 h-12 rounded-full border-4 border-ink-700 border-t-gold-400 animate-spin" />
      </div>
    );
  }

  if (!pick || !game) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center px-6">
        <div className="text-center">
          <p className="text-ink-400 text-lg mb-4">Pick not found.</p>
          <Link to="/" className="text-gold-400 font-semibold">Go to LockMart</Link>
        </div>
      </div>
    );
  }

  const isOwnPick = profile?.user_id === pick.user_id;
  const record = calculateRecord(userPicks);

  return (
    <div className="min-h-screen bg-gradient-dark flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        {/* Promotional graphic card */}
        <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-ink-950 via-ink-900 to-ink-950 border-2 border-gold-400/20 mb-6">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-gold" />
          <div className="absolute bottom-0 left-0 w-full h-1 bg-gradient-gold" />

          <div className="p-6">
            {/* Logo */}
            <div className="text-center mb-4">
              <span className="font-display font-black text-2xl text-white">
                LOCK<span className="text-gradient-gold">MART</span>
              </span>
            </div>

            {/* Locked Pick badge */}
            <div className="flex justify-center mb-4">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gold-400/10 border border-gold-400/30">
                <Lock size={16} className="text-gold-400" />
                <span className="font-display font-black text-sm text-gold-400 tracking-widest">LOCKED PICK</span>
              </div>
            </div>

            {/* Sport */}
            <div className="text-center mb-3">
              <span className="px-3 py-1 rounded-md bg-gold-400/10 text-gold-400 text-xs font-bold tracking-wider">
                {pick.sport_name}
              </span>
              {pick.units && pick.units > 1 && (
                <span className="ml-2 px-3 py-1 rounded-md bg-gold-400/10 text-gold-400 text-xs font-bold tracking-wider">
                  {pick.units} UNIT{pick.units > 1 ? 'S' : ''}
                </span>
              )}
            </div>

            {/* Matchup */}
            <div className="text-center mb-4">
              <div className="font-display font-black text-2xl text-white">{pick.away_team.toUpperCase()}</div>
              <div className="text-ink-500 text-sm my-1 font-bold">VS</div>
              <div className="font-display font-black text-2xl text-white">{pick.home_team.toUpperCase()}</div>
            </div>

            {/* Game info */}
            <div className="text-center text-sm text-ink-400 mb-4">
              {new Date(game.game_date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
              {' — '}{game.game_time}
            </div>

            <div className="border-t border-ink-700 my-2" />

            {/* Handicapper */}
            <div className="text-center mb-4">
              <div className="flex items-center justify-center gap-2 mb-1">
                <span className="font-display font-bold text-lg text-white">@{pick.username}</span>
                {pickProfile?.is_verified && <Check size={16} className="text-gold-400" />}
              </div>
              <div className="flex items-center justify-center gap-4 text-sm">
                <span className="text-white font-bold">Record: {formatRecord(record)}</span>
                <span className="text-gold-400 font-bold">Win%: {formatWinPct(record.winPercentage)}</span>
              </div>
            </div>

            {/* CTA */}
            {!isOwnPick && !unlocked && (
              <div className="rounded-xl bg-gradient-gold p-4 text-center">
                <div className="font-display font-black text-ink-950 text-lg">WANT THE PICK?</div>
                <div className="font-display font-bold text-ink-950 text-sm mt-1">JOIN LOCKMART & UNLOCK IT</div>
              </div>
            )}

            {unlocked && (
              <div className="rounded-xl bg-success-500/20 border border-success-500/30 p-4 text-center">
                <div className="font-display font-black text-success-500 text-lg flex items-center justify-center gap-2">
                  <Check size={20} />
                  PICK UNLOCKED
                </div>
                <div className="font-display font-bold text-white text-sm mt-2">
                  {pick.selection} {pick.line}
                </div>
              </div>
            )}

            {isOwnPick && (
              <div className="rounded-xl bg-gold-400/10 border border-gold-400/30 p-4 text-center">
                <div className="font-display font-bold text-gold-400 text-sm">THIS IS YOUR PICK</div>
                <div className="text-white text-sm mt-1">{pick.selection} {pick.line}</div>
                {unlockCount > 0 && (
                  <div className="flex items-center justify-center gap-1.5 mt-2 text-xs text-gold-400 font-bold">
                    <Unlock size={12} />
                    {unlockCount} unlock{unlockCount !== 1 ? 's' : ''}
                  </div>
                )}
              </div>
            )}

            <div className="text-center mt-3">
              <span className="font-display font-black text-gold-400 text-sm tracking-widest">LOCKMART.COM</span>
            </div>
          </div>
        </div>

        {/* Action area */}
        {!session && !isOwnPick && (
          <div className="space-y-3">
            <Link
              to="/signup"
              className="block w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-center hover:shadow-gold transition-all"
            >
              CREATE YOUR PROFILE
            </Link>
            <Link
              to="/signin"
              className="block w-full py-3 rounded-xl bg-ink-800 border border-ink-700 text-white font-semibold text-center hover:border-gold-400/30 transition-all"
            >
              SIGN IN
            </Link>
          </div>
        )}

        {session && !isOwnPick && !unlocked && canUnlock && (
          <button
            onClick={handleUnlock}
            className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all flex items-center justify-center gap-2"
          >
            UNLOCK THIS PICK
            <ArrowRight size={20} />
          </button>
        )}

        {session && !isOwnPick && !unlocked && !canUnlock && (
          <Link
            to="/membership"
            className="block w-full py-4 rounded-xl bg-error-500/20 border border-error-500/30 text-error-500 font-display font-bold text-center hover:bg-error-500/30 transition-all"
          >
            OUT OF CREDITS — BUY MORE PICKS
          </Link>
        )}

        {unlockError && (
          <div className="mt-3 p-3 rounded-xl bg-error-500/10 border border-error-500/20 text-center">
            <p className="text-sm text-error-500">{unlockError}</p>
          </div>
        )}

        {/* Disclaimer */}
        <div className="mt-6 p-3 rounded-xl bg-ink-800/50 border border-ink-700">
          <div className="flex items-start gap-2">
            <AlertTriangle size={14} className="text-gold-400 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-ink-400">
              LockMart is not a sportsbook. This is a sports pick marketplace. 18+ only.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
