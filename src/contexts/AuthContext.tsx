import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, UserMembership, CreatorSubscription, PickCreditAccount } from '@/types';
import { calculateAge } from '@/lib/utils';

interface AuthContextType {
  session: import('@supabase/supabase-js').Session | null;
  profile: Profile | null;
  membership: UserMembership | null;
  creditAccount: PickCreditAccount | null;
  subscriptions: CreatorSubscription[];
  loading: boolean;
  signUp: (email: string, password: string, metadata: Record<string, unknown>) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshMembership: () => Promise<void>;
  refreshCredits: () => Promise<void>;
  refreshSubscriptions: () => Promise<void>;
  isSubscribedTo: (creatorId: string) => boolean;
  eligibility: EligibilitySnapshot | null;
  refreshEligibility: () => Promise<void>;
}

export interface EligibilitySnapshot {
  code: string;
  eligible: boolean;
  detail?: string | null;
  restricted?: boolean;
  state_code?: string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function friendlyAuthError(message: string): string {
  if (message.includes('Invalid login credentials')) return 'Incorrect email or password. Please try again.';
  if (message.includes('already registered')) return 'An account with this email already exists. Try signing in instead.';
  if (message.includes('rate limit') || message.includes('Too many requests')) return 'Too many attempts. Please wait a moment and try again.';
  if (message.includes('Email not confirmed')) return 'Please confirm your email address before signing in.';
  if (message.includes('Password should be')) return message; // Supabase wording is already user-friendly
  if (message.includes('valid email')) return 'Please enter a valid email address.';
  return 'Something went wrong. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<import('@supabase/supabase-js').Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [membership, setMembership] = useState<UserMembership | null>(null);
  const [creditAccount, setCreditAccount] = useState<PickCreditAccount | null>(null);
  const [subscriptions, setSubscriptions] = useState<CreatorSubscription[]>([]);
  const [eligibility, setEligibility] = useState<EligibilitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // One shared loader — getSession() and onAuthStateChange( INITIAL_SESSION )
    // both fire on boot, so without the `bootstrapped` guard every cold start
    // loaded the profile, membership, credits, subscriptions, and eligibility
    // twice (10 requests instead of 5).
    let bootstrapped = false;
    function loadAll(userId: string) {
      loadProfile(userId);
      loadMembership(userId);
      loadCredits(userId);
      loadSubscriptions(userId);
      loadEligibility();
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        bootstrapped = true;
        loadAll(session.user.id);
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      if (event === 'TOKEN_REFRESHED') return; // hourly refresh — no data changed
      if (session) {
        if (event === 'INITIAL_SESSION' && bootstrapped) return; // already loaded via getSession()
        (async () => {
          loadAll(session.user.id);
        })();
      } else {
        setProfile(null);
        setMembership(null);
        setCreditAccount(null);
        setSubscriptions([]);
        setEligibility(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  async function loadCredits(userId: string) {
    const { data } = await supabase
      .from('pick_credit_accounts')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    setCreditAccount(data as PickCreditAccount | null);
  }

  async function loadSubscriptions(userId: string) {
    const { data } = await supabase
      .from('creator_subscriptions')
      .select('*')
      .eq('subscriber_id', userId)
      .eq('status', 'active');
    setSubscriptions((data as CreatorSubscription[]) || []);
  }

  async function loadProfile(userId: string) {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    setProfile(data as Profile | null);
    setLoading(false);
  }

  async function loadMembership(userId: string) {
    // Server-side refresh via RPC: the weekly picks reset and declined-payment
    // zeroing run in one atomic round trip. The client no longer holds UPDATE
    // rights on membership plan/price/status columns.
    const { data: refreshedData } = await supabase.rpc('refresh_my_membership');
    const refreshed = refreshedData as { membership?: unknown } | null;
    if (refreshed?.membership) {
      setMembership(refreshed.membership as UserMembership);
      return;
    }
    const { data } = await supabase
      .from('user_memberships')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    setMembership(data as UserMembership | null);
  }

  async function loadEligibility() {
    const { data } = await supabase.rpc('get_my_eligibility');
    if (data && typeof data === 'object') {
      setEligibility(data as unknown as EligibilitySnapshot);
    } else {
      setEligibility(null);
    }
  }

  async function signUp(email: string, password: string, metadata: Record<string, unknown>) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: metadata },
    });

    if (error) return { error: friendlyAuthError(error.message) };

    if (data.user) {
      const username = metadata.username as string;

      const { error: profileError } = await supabase.from('profiles').insert({
        user_id: data.user.id,
        username,
        email,
        first_name: metadata.first_name || '',
        last_name: metadata.last_name || '',
        date_of_birth: metadata.date_of_birth,
        bio: metadata.bio || '',
        state_code: metadata.state_code || null,
      });

      if (profileError) {
        if (profileError.code === '23505' || profileError.message.includes('duplicate key')) {
          return { error: 'That username is already taken. Please choose another.' };
        }
        return { error: 'Could not create your profile. Please try again.' };
      }

      await supabase.rpc('grant_signup_credits');

    }

    return { error: null };
  }

  async function signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: friendlyAuthError(error.message) };
    // onAuthStateChange fires for SIGNED_IN and loads everything in parallel;
    // awaiting here duplicated every request on the sign-in path.
    return { error: null };
  }

  async function resetPassword(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return { error: error ? friendlyAuthError(error.message) : null };
  }

  async function updatePassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error ? friendlyAuthError(error.message) : null };
  }

  async function signOut() {
    await supabase.auth.signOut();
    setProfile(null);
    setMembership(null);
    setCreditAccount(null);
    setSubscriptions([]);
    setEligibility(null);
    setSession(null);
  }

  async function refreshProfile() {
    if (session) {
      await loadProfile(session.user.id);
    }
  }

  async function refreshMembership() {
    if (session) {
      await loadMembership(session.user.id);
    }
  }

  async function refreshCredits() {
    if (session) {
      await loadCredits(session.user.id);
    }
  }

  async function refreshSubscriptions() {
    if (session) {
      await loadSubscriptions(session.user.id);
    }
  }

  async function refreshEligibility() {
    await loadEligibility();
  }

  function isSubscribedTo(creatorId: string): boolean {
    return subscriptions.some((s) => s.creator_id === creatorId && s.status === 'active');
  }

  return (
    <AuthContext.Provider value={{ session, profile, membership, creditAccount, subscriptions, loading, signUp, signIn, resetPassword, updatePassword, signOut, refreshProfile, refreshMembership, refreshCredits, refreshSubscriptions, isSubscribedTo, eligibility, refreshEligibility }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}

export { calculateAge };
