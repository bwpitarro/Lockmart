import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Clock, ChevronRight, RefreshCw, Wifi, WifiOff, Search, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchLiveOdds } from '@/lib/oddsApi';
import type { Game } from '@/types';

export default function GamesPage() {
  const [games, setGames] = useState<Game[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const loadGames = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true);
    else setLoading(true);

    // Try live odds from the edge function first
    const liveResult = await fetchLiveOdds('all');

    if (liveResult.live && liveResult.games.length > 0) {
      setGames(liveResult.games);
      setIsLive(true);
      setStatusMessage('');
    } else if (liveResult.stale && liveResult.games.length > 0) {
      // Provider outage: show the last known odds clearly labeled as stale
      setGames(liveResult.games);
      setIsLive(false);
      setStatusMessage(liveResult.message || 'Showing recent odds — live odds are temporarily unavailable');
    } else {
      // Fall back to database sample data
      const { data } = await supabase
        .from('games')
        .select('*')
        .order('commence_time', { ascending: true });
      setGames((data as Game[]) || []);
      setIsLive(false);
      setStatusMessage(liveResult.message || 'Showing sample data — connect The Odds API for live lines');
    }

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadGames();
  }, [loadGames]);

  const sports = ['all', 'nfl', 'ncaa', 'nba', 'mlb', 'nhl'];
  const sportLabels: Record<string, string> = {
    all: 'All Sports',
    nfl: 'NFL',
    ncaa: 'NCAA',
    nba: 'NBA',
    mlb: 'MLB',
    nhl: 'NHL',
  };

  const filtered = games.filter((g) => {
    const matchesSport = filter === 'all' || g.sport_key === filter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q ||
      g.away_team.toLowerCase().includes(q) ||
      g.home_team.toLowerCase().includes(q) ||
      (g.sport_name || '').toLowerCase().includes(q);
    return matchesSport && matchesSearch;
  });

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      <div className="mb-8">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h1 className="font-display font-black text-4xl text-white mb-2">GAMES</h1>
            <p className="text-ink-300">Select a game to view available lines and submitted picks.</p>
          </div>
          <button
            onClick={() => loadGames(true)}
            disabled={refreshing}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ink-800 border border-ink-700 text-ink-200 text-sm font-semibold hover:border-gold-400/30 transition-all disabled:opacity-50"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin text-gold-400' : 'text-gold-400'} />
            <span className="hidden sm:inline">{refreshing ? 'Refreshing...' : 'Refresh Odds'}</span>
          </button>
        </div>

        {/* Live/Offline indicator */}
        <div className="flex items-center gap-2 mt-3">
          {isLive ? (
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-success-500/10 border border-success-500/20 text-xs font-semibold text-success-500">
              <Wifi size={12} />
              LIVE ODDS — The Odds API
            </span>
          ) : (
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-ink-800 border border-ink-700 text-xs font-semibold text-ink-400">
              <WifiOff size={12} />
              {statusMessage}
            </span>
          )}
        </div>
      </div>

      {/* Search bar */}
      <div className="relative mb-4">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          type="text"
          placeholder="Search by team name or sport..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-11 pr-10 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-sm placeholder:text-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Sport filters */}
      <div className="flex gap-2 mb-6 overflow-x-auto scrollbar-thin pb-2">
        {sports.map((sport) => (
          <button
            key={sport}
            onClick={() => setFilter(sport)}
            className={`px-4 py-2 rounded-lg font-semibold text-sm whitespace-nowrap transition-all duration-200 ${
              filter === sport
                ? 'bg-gradient-gold text-ink-950'
                : 'bg-ink-800 text-ink-300 hover:text-white hover:bg-ink-700'
            }`}
          >
            {sportLabels[sport]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-ink-800 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-ink-400 text-lg">
            {searchQuery ? `No games found for "${searchQuery}".` : 'No games available for this sport right now.'}
          </p>
          <p className="text-ink-500 text-sm mt-2">
            {searchQuery ? 'Try a different team name or clear your search.' : 'Game lines are provided by The Odds API.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((game) => {
            const gameId = game.id || game.event_id;
            return (
              <Link
                key={gameId}
                to={`/games/${encodeURIComponent(gameId)}`}
                state={{ gameData: game }}
                className="group p-5 rounded-2xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all duration-300"
              >
                <div className="flex items-center justify-between mb-4">
                  <span className="px-3 py-1 rounded-md bg-gold-400/10 text-gold-400 text-xs font-bold tracking-wider">
                    {game.sport_name}
                  </span>
                  <span className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    game.status === 'completed' ? 'bg-ink-700 text-ink-400' : 'bg-success-500/10 text-success-500'
                  }`}>
                    {game.status === 'completed' ? 'COMPLETED' : 'UPCOMING'}
                  </span>
                </div>

                <div className="space-y-2 mb-4">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-lg text-white">{game.away_team}</span>
                    <span className="text-sm text-ink-400">{game.spread_away?.point || '—'}</span>
                  </div>
                  <div className="border-t border-ink-700" />
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-lg text-white">{game.home_team}</span>
                    <span className="text-sm text-ink-400">{game.spread_home?.point || '—'}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-sm text-ink-400">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <Calendar size={14} />
                      {new Date(game.commence_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' })}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock size={14} />
                      {new Date(game.commence_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Chicago' })}
                    </span>
                  </div>
                  <ChevronRight size={20} className="text-ink-500 group-hover:text-gold-400 group-hover:translate-x-1 transition-all" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
