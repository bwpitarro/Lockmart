import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, UserMembership, CreatorSubscription, PickCreditAccount } from '@/types';
import { calculateAge, nextWednesdayRefresh } from '@/lib/utils';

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
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        loadProfile(session.user.id);
        loadMembership(session.user.id);
        loadCredits(session.user.id);
        loadSubscriptions(session.user.id);
        loadEligibility();
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        (async () => {
          await loadProfile(session.user.id);
          await loadMembership(session.user.id);
          await loadCredits(session.user.id);
          await loadSubscriptions(session.user.id);
          await loadEligibility();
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
    const { data } = await supabase
      .from('user_memberships')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    const mem = data as UserMembership | null;

    if (mem && mem.status === 'active') {
      // If payment was declined, user gets no picks until card is updated
      if (mem.payment_status === 'declined') {
        if (mem.picks_remaining > 0) {
          await supabase
            .from('user_memberships')
            .update({ picks_remaining: 0 })
            .eq('user_id', userId);
          const { data: updated } = await supabase
            .from('user_memberships')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle();
          setMembership(updated as UserMembership | null);
          return;
        }
        setMembership(mem);
        return;
      }

      const now = new Date();
      const refreshDue = new Date(mem.next_refresh) <= now;

      if (refreshDue) {
        const hasPendingChange = !!mem.pending_plan_change;
        const newPicksPerWeek = hasPendingChange
          ? mem.pending_plan_change!.picks_per_week
          : mem.picks_per_week;

        const update: Record<string, unknown> = {
          picks_remaining: newPicksPerWeek,
          next_refresh: nextWednesdayRefresh(),
        };

        if (hasPendingChange) {
          update.plan_tier = mem.pending_plan_change!.plan_tier;
          update.billing_type = mem.pending_plan_change!.billing_type;
          update.price = mem.pending_plan_change!.price;
          update.picks_per_week = mem.pending_plan_change!.picks_per_week;
          update.pending_plan_change = null;
          update.started_at = new Date().toISOString();
        }

        await supabase
          .from('user_memberships')
          .update(update)
          .eq('user_id', userId);

        const { data: refreshed } = await supabase
          .from('user_memberships')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();
        setMembership(refreshed as UserMembership | null);
        return;
      }
    }

    setMembership(mem);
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
    if (data.user) {
      await loadProfile(data.user.id);
      await loadMembership(data.user.id);
      await loadCredits(data.user.id);
      await loadSubscriptions(data.user.id);
    }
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
