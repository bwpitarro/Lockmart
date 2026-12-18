import { useEffect, useState, useCallback } from 'react';
import { useParams, useLocation, Link } from 'react-router-dom';
import { ArrowLeft, Lock, Calendar, Clock, AlertCircle, Wifi, Search, User, Loader2, Plus, Layers, Pencil, Unlock, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useParlay } from '@/contexts/ParlayContext';
import { fetchLiveOdds, fetchPlayerProps } from '@/lib/oddsApi';
import type { Game, Pick, PlayerProp, ParlayBasketLeg } from '@/types';
import ShareModal from '@/components/ShareModal';
import EditPickModal from '@/components/EditPickModal';

interface MarketOption {
  label: string;
  value: string;
  line: string;
  odds: string;
}

function formatAmericanOdds(price: number): string {
  if (price > 0) return `+${price}`;
  return String(price);
}

function isOppositePick(
  existingMarket: string,
  existingSelection: string,
  existingLine: string,
  newMarket: string,
  newSelection: string,
  newLine: string,
  awayTeam: string,
  homeTeam: string,
): boolean {
  if (existingMarket !== newMarket) return false;

  // Spread / Moneyline: opposite team
  if (newMarket === 'Spread' || newMarket === 'Moneyline') {
    if (existingSelection === awayTeam && newSelection === homeTeam) return true;
    if (existingSelection === homeTeam && newSelection === awayTeam) return true;
    return false;
  }

  // Total: Over vs Under
  if (newMarket === 'Total') {
    if ((existingSelection === 'Over' && newSelection === 'Under') ||
        (existingSelection === 'Under' && newSelection === 'Over')) {
      return true;
    }
    return false;
  }

  // Player props (MLB, NBA, NHL): selection format is "PlayerName Over" / "PlayerName Under"
  if (newMarket !== 'Anytime TD') {
    const exParts = existingSelection.split(' ');
    const newParts = newSelection.split(' ');
    const exMarker = exParts[exParts.length - 1];
    const newMarker = newParts[newParts.length - 1];
    const exPlayer = exParts.slice(0, -1).join(' ');
    const newPlayer = newParts.slice(0, -1).join(' ');
    if (
      exPlayer === newPlayer &&
      existingLine === newLine &&
      ((exMarker === 'Over' && newMarker === 'Under') ||
        (exMarker === 'Under' && newMarker === 'Over'))
    ) {
      return true;
    }
    return false;
  }

  return false;
}

export default function GameDetailPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const location = useLocation();
  const { profile, session, creditAccount, refreshCredits } = useAuth();
  const { addToBasket, basket, openBuilder } = useParlay();
  const [game, setGame] = useState<Game | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [selectedMarket, setSelectedMarket] = useState<string>('spread');
  const [selectedOption, setSelectedOption] = useState<MarketOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successPick, setSuccessPick] = useState<Pick | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [unlockedPickIds, setUnlockedPickIds] = useState<Map<string, number>>(new Map());
  const [editingPick, setEditingPick] = useState<Pick | null>(null);
  const [unlockingPickId, setUnlockingPickId] = useState<string | null>(null);
  const [alreadyUnlockedId, setAlreadyUnlockedId] = useState<string | null>(null);
  const [unlockError, setUnlockError] = useState('');
  const [unlockedGamePicks, setUnlockedGamePicks] = useState<Pick[]>([]);
  const [pickUnits, setPickUnits] = useState(1);

  // Player props state
  const [playerProps, setPlayerProps] = useState<PlayerProp[]>([]);
  const [propsLoading, setPropsLoading] = useState(false);
  const [propsError, setPropsError] = useState('');
  const [propsLoaded, setPropsLoaded] = useState(false);
  const [propSearch, setPropSearch] = useState('');
  const [selectedProp, setSelectedProp] = useState<PlayerProp | null>(null);
  const [mlbPropTab, setMlbPropTab] = useState<string>('batter_hits');

  const loadPlayerProps = useCallback(async (sportKey: string, eventId: string) => {
    setPropsLoading(true);
    setPropsError('');
    const result = await fetchPlayerProps(sportKey, eventId);
    setPlayerProps(result.props);
    setPropsError(result.message || '');
    setPropsLoaded(true);
    setPropsLoading(false);
  }, []);

  const loadData = useCallback(async () => {
    let gameData: Game | null = null;

    const passedGame = (location.state as { gameData?: Game })?.gameData;
    if (passedGame) {
      gameData = passedGame;
      setIsLive(true);
    }

    if (!gameData) {
      const { data: dbGame } = await supabase
        .from('games')
        .select('*')
        .eq('id', gameId)
        .maybeSingle();

      if (dbGame) {
        gameData = dbGame as Game;
      } else {
        const { data: dbGameByEvent } = await supabase
          .from('games')
          .select('*')
          .eq('event_id', gameId)
          .maybeSingle();
        if (dbGameByEvent) {
          gameData = dbGameByEvent as Game;
        }
      }
    }

    if (!gameData) {
      const liveResult = await fetchLiveOdds('all');
      if (liveResult.live) {
        const liveGame = liveResult.games.find((g) => g.event_id === gameId);
        if (liveGame) {
          gameData = liveGame;
          setIsLive(true);
        }
      }
    }

    setGame(gameData);

    if (gameData) {
      let gameIdForPicks = gameData.id || '';
      if (!gameIdForPicks) {
        const { data: dbGame } = await supabase
          .from('games')
          .select('id')
          .eq('event_id', gameData.event_id)
          .maybeSingle();
        gameIdForPicks = dbGame?.id || '';
      }

      let picksData: Pick[] = [];
      if (gameIdForPicks) {
        const { data } = await supabase
          .from('picks')
          .select('*')
          .eq('game_id', gameIdForPicks);
        picksData = (data as Pick[]) || [];
      } else {
        const { data } = await supabase
          .from('picks')
          .select('*')
          .eq('event_id', gameData.event_id);
        picksData = (data as Pick[]) || [];
      }
      setPicks(picksData);

      if (picksData.length > 0) {
        const pickIds = picksData.map((p) => p.id);
        const { data: unlocks } = await supabase
          .from('unlocked_picks')
          .select('pick_id')
          .in('pick_id', pickIds);
        const unlockMap = new Map<string, number>();
        for (const u of (unlocks as { pick_id: string }[]) || []) {
          if (u.pick_id) {
            unlockMap.set(u.pick_id, (unlockMap.get(u.pick_id) || 0) + 1);
          }
        }
        setUnlockedPickIds(unlockMap);
      }

      // Load the current user's unlocked picks for this game so we can block duplicate submissions
      if (session) {
        const { data: myUnlocks } = await supabase
          .from('unlocked_picks')
          .select(`pick_id, picks!inner(*)`)
          .eq('user_id', session.user.id);
        const unlockedPicks = ((myUnlocks as unknown as { picks: Pick }[]) || [])
          .map((u) => u.picks)
          .filter((p) => p.game_id === gameIdForPicks || p.event_id === gameData.event_id);
        setUnlockedGamePicks(unlockedPicks);
      }
    }

    setLoading(false);
  }, [gameId, location.state]);

  useEffect(() => {
    if (gameId) loadData();
  }, [loadData, gameId]);

  async function ensureGameInDb(gameData: Game): Promise<string> {
    if (gameData.id) return gameData.id;

    const { data: existing } = await supabase
      .from('games')
      .select('id')
      .eq('event_id', gameData.event_id)
      .maybeSingle();

    if (existing) return existing.id;

    const { data: inserted, error: insertErr } = await supabase
      .from('games')
      .insert({
        event_id: gameData.event_id,
        sport_key: gameData.sport_key,
        sport_name: gameData.sport_name,
        away_team: gameData.away_team,
        home_team: gameData.home_team,
        game_date: gameData.game_date,
        game_time: gameData.game_time,
        commence_time: gameData.commence_time,
        status: gameData.status,
        spread_away: gameData.spread_away || {},
        spread_home: gameData.spread_home || {},
        moneyline_away: gameData.moneyline_away || {},
        moneyline_home: gameData.moneyline_home || {},
        total_over: gameData.total_over || {},
        total_under: gameData.total_under || {},
        season: gameData.season,
        week: gameData.week,
      })
      .select('id')
      .single();

    if (insertErr || !inserted) {
      throw new Error('Failed to create game record');
    }

    return inserted.id;
  }

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="h-8 w-32 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="h-48 rounded-2xl bg-ink-800 animate-pulse mb-6" />
        <div className="h-32 rounded-2xl bg-ink-800 animate-pulse" />
      </div>
    );
  }

  if (!game) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto text-center py-20">
        <p className="text-ink-400 text-lg">Game not found.</p>
        <Link to="/games" className="mt-4 inline-block text-gold-400 font-semibold">Back to Games</Link>
      </div>
    );
  }

  const isNFL = game.sport_key === 'nfl';
  const isMLB = game.sport_key === 'mlb';
  const isNBA = game.sport_key === 'nba';
  const isNHL = game.sport_key === 'nhl';
  const hasProps = isNFL || isMLB || isNBA || isNHL;

  const markets: Record<string, MarketOption[]> = {
    spread: [
      { label: game.away_team, value: game.away_team, line: game.spread_away?.point || '', odds: game.spread_away?.price || '' },
      { label: game.home_team, value: game.home_team, line: game.spread_home?.point || '', odds: game.spread_home?.price || '' },
    ],
    moneyline: [
      { label: game.away_team, value: game.away_team, line: '', odds: game.moneyline_away?.price || '' },
      { label: game.home_team, value: game.home_team, line: '', odds: game.moneyline_home?.price || '' },
    ],
    total: [
      { label: 'Over', value: 'Over', line: game.total_over?.point || '', odds: game.total_over?.price || '' },
      { label: 'Under', value: 'Under', line: game.total_under?.point || '', odds: game.total_under?.price || '' },
    ],
  };

  const marketLabels: Record<string, string> = {
    spread: 'Spread',
    moneyline: 'Moneyline',
    total: 'Total',
    props: 'Player Props',
  };

  const marketKeys = hasProps ? ['spread', 'moneyline', 'total', 'props'] : ['spread', 'moneyline', 'total'];

  // MLB prop sub-markets
  const mlbPropMarkets = [
    { key: 'batter_hits', label: 'Hits' },
    { key: 'batter_home_runs', label: 'Home Runs' },
    { key: 'pitcher_strikeouts', label: 'Strikeouts (P)' },
  ];

  // NBA prop sub-markets
  const nbaPropMarkets = [
    { key: 'player_points', label: 'Points' },
    { key: 'player_rebounds', label: 'Rebounds' },
    { key: 'player_assists', label: 'Assists' },
  ];

  // NHL prop sub-markets
  const nhlPropMarkets = [
    { key: 'player_goals', label: 'Goals' },
    { key: 'player_assists', label: 'Assists' },
    { key: 'player_points', label: 'Points' },
  ];

  // Active prop sub-market tab state
  const propMarkets = isNBA ? nbaPropMarkets : isNHL ? nhlPropMarkets : mlbPropMarkets;
  const activePropTab = isNBA ? (nbaPropMarkets.find((m) => m.key === mlbPropTab)?.key || 'player_points') : isNHL ? (nhlPropMarkets.find((m) => m.key === mlbPropTab)?.key || 'player_goals') : mlbPropTab;

  async function handleLockPick() {
    if ((!selectedOption && !selectedProp) || !game || !session) return;
    setSubmitting(true);
    setError('');

    try {
      const dbGameId = await ensureGameInDb(game);

      let pickMarket: string;
      let pickSelection: string;
      let pickLine: string;
      let pickOdds: string;

      if (selectedMarket === 'props' && selectedProp) {
        if (isMLB) {
          const propMarketLabel = mlbPropMarkets.find((m) => m.key === selectedProp.market)?.label || selectedProp.market;
          pickMarket = propMarketLabel;
          pickSelection = `${selectedProp.player_name} ${selectedProp.selection || ''}`.trim();
          pickLine = selectedProp.point !== undefined ? String(selectedProp.point) : '';
          pickOdds = formatAmericanOdds(selectedProp.price);
        } else if (isNBA || isNHL) {
          const propMarketLabel = propMarkets.find((m) => m.key === selectedProp.market)?.label || selectedProp.market;
          pickMarket = propMarketLabel;
          pickSelection = `${selectedProp.player_name} ${selectedProp.selection || ''}`.trim();
          pickLine = selectedProp.point !== undefined ? String(selectedProp.point) : '';
          pickOdds = formatAmericanOdds(selectedProp.price);
        } else {
          pickMarket = 'Anytime TD';
          pickSelection = selectedProp.player_name;
          pickLine = '';
          pickOdds = formatAmericanOdds(selectedProp.price);
        }
      } else if (selectedOption) {
        pickMarket = marketLabels[selectedMarket];
        pickSelection = selectedOption.value;
        pickLine = selectedOption.line;
        pickOdds = selectedOption.odds;
      } else {
        setSubmitting(false);
        return;
      }

      // Block submission if user already unlocked this same pick from another user
      const isDuplicateUnlock = unlockedGamePicks.some(
        (p) =>
          p.market === pickMarket &&
          p.selection === pickSelection &&
          p.line === pickLine &&
          p.user_id !== session.user.id
      );

      if (isDuplicateUnlock) {
        setError('You already unlocked this pick from another user. You cannot submit the same pick.');
        setSubmitting(false);
        return;
      }

      // Block submission if user already submitted the same pick for this game
      const isDuplicateSubmission = picks.some(
        (p) =>
          p.user_id === session.user.id &&
          p.market === pickMarket &&
          p.selection === pickSelection &&
          p.line === pickLine
      );

      if (isDuplicateSubmission) {
        setError('You already submitted this pick for this game.');
        setSubmitting(false);
        return;
      }

      // Block submission if user already submitted the opposite side for this game
      const isOppositeSubmission = picks.some(
        (p) =>
          p.user_id === session.user.id &&
          isOppositePick(
            p.market,
            p.selection,
            p.line || '',
            pickMarket,
            pickSelection,
            pickLine || '',
            game.away_team,
            game.home_team,
          )
      );

      if (isOppositeSubmission) {
        setError('You already submitted the opposite side of this pick for this game.');
        setSubmitting(false);
        return;
      }

      const newPick = {
        user_id: session.user.id,
        username: profile?.username || 'Unknown',
        sport_key: game.sport_key,
        sport_name: game.sport_name,
        game_id: dbGameId,
        event_id: game.event_id,
        away_team: game.away_team,
        home_team: game.home_team,
        market: pickMarket,
        selection: pickSelection,
        line: pickLine,
        odds: pickOdds,
        result: 'pending',
        season: game.season,
        week: game.week,
        locked: false,
        copy_status: 'NORMAL',
        share_url: '',
        units: pickUnits,
      };

      const { data, error: insertError } = await supabase
        .from('picks')
        .insert(newPick)
        .select()
        .single();

      if (insertError) {
        setError('Could not lock your pick. Please try again.');
        setSubmitting(false);
        return;
      }

      setSuccessPick(data as Pick);
      setSubmitting(false);
      setShowShare(true);
      setSelectedProp(null);
      setSelectedOption(null);
      setPickUnits(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to lock pick');
      setSubmitting(false);
    }
  }

  const canUnlock = !!creditAccount && creditAccount.credits_remaining > 0;

  async function handleUnlockPick(pickId: string, _pickUserId: string) {
    if (!session) return;
    setUnlockingPickId(pickId);

    const { data, error } = await supabase.rpc('unlock_pick', { p_pick_id: pickId });

    if (!error && data?.ok) {
      setUnlockedPickIds((prev) => {
        const next = new Map(prev);
        next.set(pickId, (next.get(pickId) || 0) + 1);
        return next;
      });
      refreshCredits();
    } else if (error?.message?.includes('ALREADY_UNLOCKED') || error?.code === '23505') {
      setUnlockedPickIds((prev) => {
        const next = new Map(prev);
        if (!next.has(pickId)) next.set(pickId, 1);
        return next;
      });
      setAlreadyUnlockedId(pickId);
      setTimeout(() => setAlreadyUnlockedId(null), 3000);
    } else if (error?.message?.includes('INSUFFICIENT_CREDITS')) {
      setUnlockError('You need a pick credit to unlock this pick.');
    } else if (
      error?.message?.includes('STATE_UNAVAILABLE') ||
      error?.message?.includes('STATE_UNKNOWN') ||
      error?.message?.includes('STATE_UNCERTAIN')
    ) {
      setUnlockError('LockMart is currently unavailable in your state.');
    } else if (error?.message?.includes('ACCOUNT_RESTRICTED')) {
      setUnlockError('Your account is currently restricted. Contact support if you believe this is a mistake.');
    } else if (error?.message?.includes('PLATFORM_UNAVAILABLE')) {
      setUnlockError('LockMart is temporarily unavailable. Please try again later.');
    } else if (error) {
      setUnlockError('Could not unlock this pick. Please try again.');
    } else if (data && !data.ok) {
      setUnlockError('Could not unlock this pick. Please try again.');
    }
    setUnlockingPickId(null);
  }

  // Filter player props by search
  const filteredProps = playerProps.filter((p) => {
    if ((isMLB || isNBA || isNHL) && p.market !== activePropTab) return false;
    if (propSearch) {
      return p.player_name.toLowerCase().includes(propSearch.toLowerCase());
    }
    return true;
  });

  // The current selection for the "Your Pick" summary
  const currentSelection = selectedMarket === 'props'
    ? (selectedProp ? {
        label: isMLB || isNBA || isNHL ? `${selectedProp.player_name} ${selectedProp.selection || ''}`.trim() : selectedProp.player_name,
        line: (isMLB || isNBA || isNHL) && selectedProp.point !== undefined ? String(selectedProp.point) : '',
        odds: formatAmericanOdds(selectedProp.price),
      } : null)
    : selectedOption;
  const currentMarketLabel = selectedMarket === 'props'
    ? (isMLB ? (mlbPropMarkets.find((m) => m.key === mlbPropTab)?.label || 'Player Props') : isNBA ? (nbaPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : isNHL ? (nhlPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : 'Anytime TD Scorer')
    : marketLabels[selectedMarket];

  function buildBasketLeg(): ParlayBasketLeg | null {
    if (selectedMarket === 'props' && selectedProp) {
      const basketMarket = isMLB
        ? (mlbPropMarkets.find((m) => m.key === selectedProp.market)?.label || selectedProp.market)
        : isNBA
          ? (nbaPropMarkets.find((m) => m.key === selectedProp.market)?.label || selectedProp.market)
          : isNHL
            ? (nhlPropMarkets.find((m) => m.key === selectedProp.market)?.label || selectedProp.market)
            : 'Anytime TD';
      const basketSelection = isMLB || isNBA || isNHL
        ? `${selectedProp.player_name} ${selectedProp.selection || ''}`.trim()
        : selectedProp.player_name;
      return {
        event_id: game!.event_id,
        game_id: game!.id || '',
        sport_key: game!.sport_key,
        sport_name: game!.sport_name,
        away_team: game!.away_team,
        home_team: game!.home_team,
        market: basketMarket,
        selection: basketSelection,
        line: (isMLB || isNBA || isNHL) && selectedProp.point !== undefined ? String(selectedProp.point) : '',
        odds: formatAmericanOdds(selectedProp.price),
        game_date: game!.game_date,
        game_time: game!.game_time,
      };
    } else if (selectedOption) {
      return {
        event_id: game!.event_id,
        game_id: game!.id || '',
        sport_key: game!.sport_key,
        sport_name: game!.sport_name,
        away_team: game!.away_team,
        home_team: game!.home_team,
        market: currentMarketLabel,
        selection: selectedOption.value,
        line: selectedOption.line,
        odds: selectedOption.odds,
        game_date: game!.game_date,
        game_time: game!.game_time,
      };
    }
    return null;
  }

  // Check if the current selection matches a pick the user already unlocked
  const selectionIsDuplicate = (() => {
    if (!currentSelection || unlockedGamePicks.length === 0) return false;
    const checkMarket = selectedMarket === 'props'
      ? (isMLB ? (mlbPropMarkets.find((m) => m.key === mlbPropTab)?.label || 'Player Props') : isNBA ? (nbaPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : isNHL ? (nhlPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : 'Anytime TD')
      : marketLabels[selectedMarket];
    return unlockedGamePicks.some(
      (p) =>
        p.market === checkMarket &&
        p.selection === currentSelection.label &&
        p.line === (currentSelection.line || '') &&
        p.user_id !== session?.user.id
    );
  })();

  // Check if the current selection matches a pick the user already submitted for this game
  const selectionAlreadySubmitted = (() => {
    if (!currentSelection || !session || !game) return false;
    const checkMarket = selectedMarket === 'props'
      ? (isMLB ? (mlbPropMarkets.find((m) => m.key === mlbPropTab)?.label || 'Player Props') : isNBA ? (nbaPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : isNHL ? (nhlPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : 'Anytime TD')
      : marketLabels[selectedMarket];
    return picks.some(
      (p) =>
        p.user_id === session.user.id &&
        p.market === checkMarket &&
        p.selection === currentSelection.label &&
        p.line === (currentSelection.line || '')
    );
  })();

  // Check if the current selection is the opposite side of a pick the user already submitted
  const selectionIsOpposite = (() => {
    if (!currentSelection || !session || !game) return false;
    const checkMarket = selectedMarket === 'props'
      ? (isMLB ? (mlbPropMarkets.find((m) => m.key === mlbPropTab)?.label || 'Player Props') : isNBA ? (nbaPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : isNHL ? (nhlPropMarkets.find((m) => m.key === activePropTab)?.label || 'Player Props') : 'Anytime TD')
      : marketLabels[selectedMarket];
    return picks.some(
      (p) =>
        p.user_id === session.user.id &&
        isOppositePick(
          p.market,
          p.selection,
          p.line || '',
          checkMarket,
          currentSelection.label,
          currentSelection.line || '',
          game.away_team,
          game.home_team,
        )
    );
  })();

  // Check if the current selection is already in the parlay basket
  const currentLeg = buildBasketLeg();
  const isInBasket = currentLeg
    ? basket.some((l) => l.event_id === currentLeg.event_id && l.selection === currentLeg.selection && l.market === currentLeg.market)
    : false;

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <Link to="/games" className="inline-flex items-center gap-2 text-ink-400 hover:text-white mb-6 text-sm">
        <ArrowLeft size={16} />
        Back to Games
      </Link>

      {/* Live indicator */}
      {isLive && (
        <div className="mb-4 flex items-center gap-2">
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-success-500/10 border border-success-500/20 text-xs font-semibold text-success-500">
            <Wifi size={12} />
            LIVE ODDS
          </span>
        </div>
      )}

      {/* Game Header */}
      <div className="mb-8 p-6 rounded-2xl bg-gradient-card border border-ink-700">
        <div className="flex items-center gap-2 mb-4">
          <span className="px-3 py-1 rounded-md bg-gold-400/10 text-gold-400 text-xs font-bold tracking-wider">
            {game.sport_name}
          </span>
          <span className="text-sm text-ink-400">
            {game.season} — Week {game.week}
          </span>
        </div>
        <h1 className="font-display font-black text-3xl md:text-4xl text-white mb-3">
          {game.away_team.toUpperCase()} <span className="text-ink-500">VS</span> {game.home_team.toUpperCase()}
        </h1>
        <div className="flex items-center gap-4 text-sm text-ink-300">
          <span className="flex items-center gap-1">
            <Calendar size={16} />
            {new Date(game.commence_time).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Chicago' })}
          </span>
          <span className="flex items-center gap-1">
            <Clock size={16} />
            {new Date(game.commence_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Chicago' })}
          </span>
        </div>
      </div>

      {/* Pick Creation */}
      {game.status === 'upcoming' && (
        <div className="mb-8">
          <h2 className="font-display font-black text-2xl text-white mb-4">CREATE YOUR PICK</h2>

          {/* Market selector */}
          <div className="flex gap-2 mb-4 flex-wrap">
            {marketKeys.map((key) => (
              <button
                key={key}
                onClick={() => {
                  setSelectedMarket(key);
                  setSelectedOption(null);
                  setSelectedProp(null);
                  // Auto-load props when switching to props tab for the first time
                  if (key === 'props' && !propsLoaded && !propsLoading && game.event_id) {
                    loadPlayerProps(game.sport_key, game.event_id);
                  }
                }}
                className={`px-5 py-2.5 rounded-lg font-semibold text-sm transition-all duration-200 ${
                  selectedMarket === key
                    ? 'bg-gradient-gold text-ink-950'
                    : 'bg-ink-800 text-ink-300 hover:text-white'
                }`}
              >
                {marketLabels[key]}
              </button>
            ))}
          </div>

          {/* Standard market options */}
          {selectedMarket !== 'props' && (
            <div className="grid grid-cols-2 gap-3 mb-6">
              {markets[selectedMarket].map((option, i) => {
                const hasOdds = option.odds || option.line;
                return (
                  <button
                    key={i}
                    onClick={() => setSelectedOption(option)}
                    disabled={!hasOdds}
                    className={`p-4 rounded-xl border text-left transition-all duration-200 ${
                      !hasOdds
                        ? 'bg-ink-800/50 border-ink-700 text-ink-500 cursor-not-allowed'
                        : selectedOption?.value === option.value && selectedOption?.line === option.line
                          ? 'bg-gold-400/10 border-gold-400 text-white'
                          : 'bg-ink-800 border-ink-700 text-ink-200 hover:border-gold-400/30'
                    }`}
                  >
                    <div className="font-display font-bold text-lg">
                      {option.label}
                      {option.line && <span className="ml-2 text-gold-400">{option.line}</span>}
                    </div>
                    <div className="text-sm text-ink-400 mt-1">
                      {hasOdds ? `Odds: ${option.odds || 'Even'}` : 'No odds available'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Player Props */}
          {selectedMarket === 'props' && (
            <div className="mb-6">
              {/* Prop sub-market tabs for MLB, NBA, NHL */}
              {(isMLB || isNBA || isNHL) && (
                <div className="flex gap-2 mb-4">
                  {propMarkets.map((m) => (
                    <button
                      key={m.key}
                      onClick={() => {
                        setMlbPropTab(m.key);
                        setSelectedProp(null);
                      }}
                      className={`px-4 py-2 rounded-lg font-semibold text-sm transition-all duration-200 ${
                        activePropTab === m.key
                          ? 'bg-gold-400/20 border border-gold-400 text-gold-400'
                          : 'bg-ink-800 border border-ink-700 text-ink-300 hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Search bar */}
              <div className="relative mb-4">
                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  type="text"
                  placeholder="Search players..."
                  value={propSearch}
                  onChange={(e) => setPropSearch(e.target.value)}
                  className="w-full pl-11 pr-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-sm placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
                />
              </div>

              {/* Props loading state */}
              {propsLoading && (
                <div className="flex items-center justify-center py-12 rounded-xl bg-ink-800 border border-ink-700">
                  <Loader2 size={24} className="text-gold-400 animate-spin" />
                  <span className="ml-3 text-ink-400 text-sm">Loading player props...</span>
                </div>
              )}

              {/* Props error state */}
              {!propsLoading && propsError && playerProps.length === 0 && (
                <div className="p-6 rounded-xl bg-ink-800 border border-ink-700 text-center">
                  <p className="text-ink-400 text-sm mb-2">{propsError}</p>
                  <button
                    onClick={() => game.event_id && loadPlayerProps(game.sport_key, game.event_id)}
                    className="mt-2 px-4 py-2 rounded-lg bg-ink-700 text-white text-sm font-semibold hover:bg-ink-600 transition-all"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Props list */}
              {!propsLoading && playerProps.length > 0 && (
                <>
                  <div className="text-xs text-ink-400 font-semibold uppercase tracking-wider mb-2 flex items-center justify-between">
                    <span>
                      {isMLB || isNBA || isNHL
                        ? `${propMarkets.find((m) => m.key === activePropTab)?.label?.toUpperCase() || 'PLAYER PROPS'} (${filteredProps.length})`
                        : `ANYTIME TD SCORERS (${filteredProps.length})`
                      }
                    </span>
                    <span className="text-gold-400">Tap to select</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
                    {filteredProps.map((prop, i) => {
                      const isSelected = selectedProp?.player_name === prop.player_name &&
                        selectedProp?.selection === prop.selection &&
                        selectedProp?.point === prop.point;
                      return (
                        <button
                          key={i}
                          onClick={() => setSelectedProp(prop)}
                          className={`w-full flex items-center justify-between p-3 rounded-lg border text-left transition-all duration-150 ${
                            isSelected
                              ? 'bg-gold-400/10 border-gold-400'
                              : 'bg-ink-800 border-ink-700 hover:border-gold-400/30'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-ink-700 flex items-center justify-center flex-shrink-0">
                              <User size={14} className="text-gold-400" />
                            </div>
                            <div>
                              <span className={`font-semibold text-sm block ${isSelected ? 'text-white' : 'text-ink-200'}`}>
                                {prop.player_name}
                              </span>
                            {isMLB || isNBA || isNHL ? (
                              <span className="text-xs text-ink-400">
                                {prop.selection} {prop.point !== undefined ? prop.point : ''}
                              </span>
                            ) : null}
                            </div>
                          </div>
                          <span className="font-display font-bold text-gold-400 text-sm flex-shrink-0">
                            {formatAmericanOdds(prop.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* No props available */}
              {!propsLoading && propsLoaded && playerProps.length === 0 && !propsError && (
                <div className="p-6 rounded-xl bg-ink-800 border border-ink-700 text-center">
                  <p className="text-ink-400 text-sm">No player props available for this game.</p>
                  <p className="text-ink-500 text-xs mt-1">Player props may not be offered for all games.</p>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="mb-4 p-4 rounded-xl bg-error-500/10 border border-error-500/20 flex items-start gap-3">
              <AlertCircle size={20} className="text-error-500 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-error-500">{error}</p>
            </div>
          )}

          {currentSelection && (
            <div className="p-4 rounded-xl bg-ink-800 border border-ink-700 mb-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-ink-400 font-semibold">YOUR PICK</span>
                  <div className="font-display font-bold text-xl text-white mt-1">
                    {currentSelection.label}
                    {currentSelection.line && <span className="ml-2 text-gold-400">{currentSelection.line}</span>}
                  </div>
                  <div className="text-sm text-ink-400 mt-1">
                    {currentMarketLabel} — {game.away_team} vs {game.home_team}
                    {currentSelection.odds && <span className="ml-2 text-gold-400">({currentSelection.odds})</span>}
                  </div>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => {
                      if (currentLeg) {
                        addToBasket(currentLeg);
                      }
                    }}
                    disabled={isInBasket}
                    className={`px-4 py-3 rounded-xl font-display font-bold text-sm transition-all flex items-center gap-2 ${
                      isInBasket
                        ? 'bg-success-500/20 text-success-500 cursor-default'
                        : 'bg-ink-700 text-white hover:bg-ink-600'
                    }`}
                  >
                    {isInBasket ? <><Layers size={16} /> IN PARLAY</> : <><Plus size={16} /> ADD TO PARLAY</>}
                  </button>
                  <button
                    onClick={handleLockPick}
                    disabled={submitting || selectionIsDuplicate || selectionAlreadySubmitted || selectionIsOpposite}
                    className="px-6 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all duration-300 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Lock size={18} />
                    {submitting ? 'LOCKING...' : selectionIsDuplicate ? 'ALREADY UNLOCKED' : selectionAlreadySubmitted ? 'ALREADY SUBMITTED' : selectionIsOpposite ? 'OPPOSITE SUBMITTED' : 'LOCK PICK'}
                  </button>
                </div>
              </div>

              {/* Unit confidence selector */}
              <div className="mt-4 pt-4 border-t border-ink-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-ink-400 font-semibold uppercase tracking-wider">Confidence</span>
                  <span className="text-xs text-ink-500">1 = low · 5 = high</span>
                </div>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((u) => (
                    <button
                      key={u}
                      onClick={() => setPickUnits(u)}
                      className={`flex-1 py-2 rounded-lg font-display font-bold text-sm transition-all duration-150 ${
                        pickUnits === u
                          ? 'bg-gradient-gold text-ink-950'
                          : 'bg-ink-700 text-ink-300 hover:text-white hover:bg-ink-600'
                      }`}
                    >
                      {u}u
                    </button>
                  ))}
                </div>
              </div>

              {selectionIsDuplicate && (
                <div className="mt-3 flex items-center gap-2 text-xs text-warning-500 font-semibold">
                  <AlertCircle size={14} />
                  You already unlocked this pick from another user. You cannot submit the same pick.
                </div>
              )}

              {selectionAlreadySubmitted && (
                <div className="mt-3 flex items-center gap-2 text-xs text-warning-500 font-semibold">
                  <AlertCircle size={14} />
                  You already submitted this pick for this game.
                </div>
              )}

              {selectionIsOpposite && (
                <div className="mt-3 flex items-center gap-2 text-xs text-warning-500 font-semibold">
                  <AlertCircle size={14} />
                  You already submitted the opposite side of this pick for this game.
                </div>
              )}

              {/* Parlay basket quick view */}
              {basket.length > 0 && (
                <div className="mt-3 pt-3 border-t border-ink-700 flex items-center justify-between">
                  <span className="text-xs text-ink-400">
                    Parlay basket: <span className="text-gold-400 font-bold">{basket.length} {basket.length === 1 ? 'leg' : 'legs'}</span>
                  </span>
                  <button
                    onClick={openBuilder}
                    className="text-xs text-gold-400 font-semibold hover:text-gold-300 transition-colors"
                  >
                    View Parlay →
                  </button>
                </div>
              )}
            </div>
          )}

          <p className="text-xs text-ink-500">
            Picks can be edited until someone unlocks them. Picks lock automatically when the game begins.
          </p>
        </div>
      )}

      {/* Submitted Picks */}
      <div>
        <h2 className="font-display font-black text-2xl text-white mb-4">
          SUBMITTED PICKS ({picks.length})
        </h2>
        {picks.length === 0 ? (
          <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
            <p className="text-ink-400">No picks submitted for this game yet.</p>
            <p className="text-ink-500 text-sm mt-1">Be the first to lock in your pick.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {picks.map((pick) => {
              const isOwnPick = profile?.user_id === pick.user_id;
              return (
                <div
                  key={pick.id}
                  className="p-4 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/20 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950">
                        {pick.username.charAt(0)}
                      </div>
                      <div>
                        <Link
                          to={`/profile/${pick.username}`}
                          className="font-semibold text-white hover:text-gold-400 transition-colors"
                        >
                          @{pick.username}
                          {isOwnPick && <span className="ml-2 text-xs text-gold-400">(YOU)</span>}
                        </Link>
                        <div className="text-xs text-ink-400">
                          {pick.market} — {new Date(pick.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                          {pick.units && pick.units > 1 && (
                            <span className="ml-2 text-gold-400 font-bold">{pick.units}u</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-xs font-bold px-2 py-1 rounded ${
                        pick.result === 'WIN' ? 'bg-success-500/20 text-success-500' :
                        pick.result === 'LOSS' ? 'bg-error-500/20 text-error-500' :
                        pick.result === 'PUSH' ? 'bg-warning-500/20 text-warning-500' :
                        pick.copy_status === 'FLAGGED' ? 'bg-error-500/20 text-error-500' :
                        pick.copy_status === 'WATCH' ? 'bg-warning-500/20 text-warning-500' :
                        'bg-ink-700 text-ink-400'
                      }`}>
                        {pick.result !== 'pending' ? pick.result :
                         pick.copy_status !== 'NORMAL' ? pick.copy_status : 'PENDING'}
                      </span>
                      {isOwnPick ? (
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-gold-400">
                            {pick.selection} {pick.line}
                          </span>
                          {!unlockedPickIds.has(pick.id) && pick.result === 'pending' && (
                            <button
                              onClick={() => setEditingPick(pick)}
                              className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300 transition-colors"
                            >
                              <Pencil size={12} />
                              Edit
                            </button>
                          )}
                          {unlockedPickIds.has(pick.id) && (
                            <span className="flex items-center gap-1.5 text-xs text-ink-500">
                              <Lock size={10} />
                              Locked
                              <span className="flex items-center gap-0.5 text-gold-400 font-bold">
                                <Unlock size={10} />
                                {unlockedPickIds.get(pick.id)}
                              </span>
                            </span>
                          )}
                        </div>
                      ) : unlockedPickIds.has(pick.id) ? (
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-bold text-white">
                            {pick.selection} {pick.line}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-success-500 font-semibold">
                            <Check size={12} />
                            {alreadyUnlockedId === pick.id ? 'ALREADY UNLOCKED' : 'UNLOCKED'}
                          </span>
                        </div>
                      ) : canUnlock ? (
                        <button
                          onClick={() => handleUnlockPick(pick.id, pick.user_id)}
                          disabled={unlockingPickId === pick.id}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-gold text-ink-950 text-xs font-display font-bold hover:shadow-gold transition-all disabled:opacity-50"
                        >
                          {unlockingPickId === pick.id ? (
                            <><Loader2 size={14} className="animate-spin" /> UNLOCKING...</>
                          ) : (
                            <><Unlock size={14} /> UNLOCK (1 CREDIT)</>
                          )}
                        </button>
                      ) : (
                        <Link
                          to="/membership"
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-error-500/20 border border-error-500/30 text-error-500 text-xs font-display font-bold hover:bg-error-500/30 transition-all"
                        >
                          <Unlock size={14} /> BUY CREDITS TO UNLOCK
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {unlockError && (
        <div className="mt-4 p-3 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{unlockError}</p>
        </div>
      )}

      {showShare && successPick && (
        <ShareModal pick={successPick} game={game} onClose={() => setShowShare(false)} />
      )}

      {editingPick && (
        <EditPickModal
          pick={editingPick}
          game={game}
          onClose={() => setEditingPick(null)}
          onSaved={() => {
            setEditingPick(null);
            loadData();
          }}
        />
      )}
    </div>
  );
}
