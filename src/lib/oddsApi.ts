import { supabase } from '@/lib/supabase';
import type { Game, PlayerProp } from '@/types';

const EDGE_FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/odds-api`;

interface OddsApiResponse {
  games: Game[];
  using_mock: boolean;
  error?: string;
  stale?: boolean;
  stale_age_minutes?: number;
  cached?: boolean;
}

interface PropsApiResponse {
  props: PlayerProp[];
  using_mock: boolean;
  error?: string;
}

export async function fetchLiveOdds(sport?: string): Promise<{ games: Game[]; live: boolean; message?: string; stale?: boolean }> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    const params = sport && sport !== 'all' ? `?sport=${sport}` : '';
    const response = await fetch(`${EDGE_FUNCTION_URL}${params}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
    });

    if (!response.ok) {
      throw new Error(`Odds API returned ${response.status}`);
    }

    const data: OddsApiResponse = await response.json();

    if (data.using_mock || data.error) {
      return { games: [], live: false, message: data.error || 'Live odds not configured' };
    }

    if (data.stale) {
      return {
        games: data.games,
        live: false,
        stale: true,
        message: `Showing the most recent odds (about ${data.stale_age_minutes ?? '?'} minutes old) — live odds are temporarily unavailable.`,
      };
    }

    return { games: data.games, live: true };
  } catch (err) {
    return { games: [], live: false, message: err instanceof Error ? err.message : 'Failed to fetch live odds' };
  }
}

export async function gradePicks(): Promise<{ graded: number; totalPending: number }> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    const response = await fetch(`${EDGE_FUNCTION_URL}?grade=true`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
    });

    if (!response.ok) return { graded: 0, totalPending: 0 };
    const data = await response.json();
    return { graded: data.graded ?? 0, totalPending: data.totalPending ?? 0 };
  } catch {
    return { graded: 0, totalPending: 0 };
  }
}

export async function fetchLiveOddsForGame(eventId: string): Promise<{ game: Game | null; live: boolean; message?: string }> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    const response = await fetch(`${EDGE_FUNCTION_URL}?event=${eventId}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
    });

    if (!response.ok) {
      throw new Error(`Odds API returned ${response.status}`);
    }

    const data: OddsApiResponse = await response.json();

    if (data.using_mock || data.error) {
      return { game: null, live: false, message: data.error || 'Live odds not configured' };
    }

    const game = data.games.find((g) => g.event_id === eventId) || null;
    return { game, live: true };
  } catch (err) {
    return { game: null, live: false, message: err instanceof Error ? err.message : 'Failed to fetch live odds' };
  }
}

export async function fetchPlayerProps(sportKey: string, eventId: string): Promise<{ props: PlayerProp[]; live: boolean; message?: string }> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    const params = `?sport=${sportKey}&event=${encodeURIComponent(eventId)}&props=true`;
    const response = await fetch(`${EDGE_FUNCTION_URL}${params}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token || import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
    });

    if (!response.ok) {
      throw new Error(`Odds API returned ${response.status}`);
    }

    const data: PropsApiResponse = await response.json();

    if (data.error) {
      return { props: [], live: false, message: data.error };
    }

    return { props: data.props || [], live: true };
  } catch (err) {
    return { props: [], live: false, message: err instanceof Error ? err.message : 'Failed to fetch player props' };
  }
}
