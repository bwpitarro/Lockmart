import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { useState, useEffect, type ReactNode } from 'react';
import SupportSection from '@/components/SupportSection';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import type { NotificationPreferences } from '@/types';
import { ParlayProvider } from '@/contexts/ParlayContext';
import AppLayout from '@/components/AppLayout';
import PublicLayout from '@/components/PublicLayout';
import ParlayBuilder from '@/components/ParlayBuilder';
import PageViewTracker from '@/components/PageViewTracker';
import HomePage from '@/pages/HomePage';
import SignUpPage from '@/pages/SignUpPage';
import SignInPage from '@/pages/SignInPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import GamesPage from '@/pages/GamesPage';
import GameDetailPage from '@/pages/GameDetailPage';
import LeaderboardPage from '@/pages/LeaderboardPage';
import CreatorsPage from '@/pages/CreatorsPage';
import ProfilePage from '@/pages/ProfilePage';
import MyPicksPage from '@/pages/MyPicksPage';
import MyUnlockedPicksPage from '@/pages/MyUnlockedPicksPage';
import ParlaysPage from '@/pages/ParlaysPage';
import WalletPage from '@/pages/WalletPage';
import MembershipPage from '@/pages/MembershipPage';
import SubscriptionsPage from '@/pages/SubscriptionsPage';
import AdminPage from '@/pages/AdminPage';
import PickSharePage from '@/pages/PickSharePage';
import CreatorSharePage from '@/pages/CreatorSharePage';
import DashboardPage from '@/pages/DashboardPage';
import FollowingPage from '@/pages/FollowingPage';

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, profile, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center">
        <div className="w-12 h-12 rounded-full border-4 border-ink-700 border-t-gold-400 animate-spin" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/signin" state={{ from: location }} replace />;
  }

  if (profile?.is_admin && location.pathname === '/dashboard') {
    return <Navigate to="/admin" replace />;
  }

  return <AppLayout>{children}</AppLayout>;
}

function PublicRoute({ children }: { children: ReactNode }) {
  return <PublicLayout>{children}</PublicLayout>;
}

function SettingsPage() {
  const { profile, signOut } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);

  useEffect(() => {
    async function loadPrefs() {
      const { data } = await supabase
        .from('notification_preferences')
        .select('*')
        .maybeSingle();
      setPrefs((data as NotificationPreferences) || null);
    }
    loadPrefs();
  }, []);

  async function setPref(key: keyof NotificationPreferences, value: boolean) {
    setPrefs((p) => (p ? { ...p, [key]: value } : p));
    await supabase
      .from('notification_preferences')
      .upsert({ user_id: profile?.user_id, [key]: value });
  }

  return (
    <div className="p-6 lg:p-8 max-w-3xl mx-auto">
        <h1 className="font-display font-black text-4xl text-white mb-2">SETTINGS</h1>
        <p className="text-ink-300 mb-8">Manage your account.</p>
        <div className="space-y-3">
          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700 flex items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-white">Account</div>
              <p className="text-sm text-ink-400">Signed in as {profile?.email || '—'}</p>
            </div>
          </div>
          <Link to={`/profile/${profile?.username || ''}`} className="block p-5 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all">
            <div className="font-semibold text-white">Profile & Creator Settings</div>
            <p className="text-sm text-ink-400">Edit your bio, photo, and creator subscription pricing.</p>
          </Link>
          <Link to="/membership" className="block p-5 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all">
            <div className="font-semibold text-white">Picks & Billing</div>
            <p className="text-sm text-ink-400">Buy credits, manage auto-recharge, and review purchase history.</p>
          </Link>
          <Link to="/wallet" className="block p-5 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all">
            <div className="font-semibold text-white">Wallet & Payouts</div>
            <p className="text-sm text-ink-400">Track earnings and manage withdrawal requests.</p>
          </Link>
          {prefs && (
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <div className="font-semibold text-white mb-3">Notifications</div>
              <div className="space-y-2.5">
                {([
                  ['notify_unlocks', 'Pick unlocks (creators)'],
                  ['notify_subscribers', 'New subscribers (creators)'],
                  ['notify_renewals', 'Subscription renewals'],
                  ['notify_cancellations', 'Subscription cancellations'],
                  ['notify_earnings', 'New earnings'],
                  ['notify_weekly_summary', 'Weekly performance summary'],
                  ['notify_milestones', 'Milestones'],
                  ['notify_followed_picks', 'New picks from creators you follow'],
                ] as [keyof NotificationPreferences, string][]).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between cursor-pointer group">
                    <span className="text-sm text-ink-300 group-hover:text-white transition-colors">{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(prefs[key])}
                      onChange={(e) => setPref(key, e.target.checked)}
                      className="w-5 h-5 rounded accent-gold-400"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
          <button
            onClick={() => signOut()}
            className="w-full p-5 rounded-xl bg-ink-800 border border-ink-700 text-left hover:border-error-500/40 transition-all"
          >
            <div className="font-semibold text-error-500">Log Out</div>
            <p className="text-sm text-ink-400">Sign out of LockMart on this device.</p>
          </button>
        </div>
    </div>
  );
}

function HelpPage() {
  return (
    <div className="p-6 lg:p-8 max-w-3xl mx-auto">
        <h1 className="font-display font-black text-4xl text-white mb-2">HELP</h1>
        <p className="text-ink-300 mb-8">Frequently asked questions, and a way to reach our team.</p>
        <SupportSection />
        <h2 className="font-display font-black text-xl text-white mt-10 mb-4">COMMON QUESTIONS</h2>
        <div className="space-y-3">
          {[
            {
              q: 'How do pick credits work?',
              a: 'Pick credits never expire. One credit unlocks one pick (or one parlay). Buy bundles on the Buy Picks page, or turn on auto-recharge so you never run out mid-game.',
            },
            {
              q: 'How do creators earn?',
              a: 'Every time a paying member unlocks one of your picks, you earn from the Creator Fund. Subscribe to other creators and 80% of their subscription goes to them. Withdraw earnings from your Wallet once your payout account is connected.',
            },
            {
              q: 'Can I edit a pick after submitting it?',
              a: 'Yes — until someone unlocks it or the game begins, whichever comes first. After that, picks are locked and graded on the final result.',
            },
            {
              q: 'Is LockMart a sportsbook?',
              a: 'No. LockMart never accepts wagers, facilitates betting, or holds betting funds. Picks are opinion and commentary only. 18+ only, and availability varies by state.',
            },
            {
              q: 'What if I have a problem with a purchase?',
              a: 'Use the support form above and choose “Payment issue.” Refund requests are reviewed case-by-case by our team; completed pick purchases are generally final.',
            },
          ].map((item, i) => (
            <details key={i} className="p-5 rounded-xl bg-gradient-card border border-ink-700 group">
              <summary className="font-semibold text-white cursor-pointer list-none flex items-center justify-between">
                {item.q}
                <span className="text-gold-400 text-sm">+</span>
              </summary>
              <p className="text-sm text-ink-400 mt-3 leading-relaxed">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<PublicRoute><HomePage /></PublicRoute>} />
      <Route path="/signup" element={<PublicRoute><SignUpPage /></PublicRoute>} />
      <Route path="/signin" element={<PublicRoute><SignInPage /></PublicRoute>} />
      <Route path="/reset-password" element={<PublicRoute><ResetPasswordPage /></PublicRoute>} />
      <Route path="/pick/:pickId" element={<PickSharePage />} />
      <Route path="/c/:slug" element={<CreatorSharePage />} />

      {/* Protected routes */}
      <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
      <Route path="/leaderboard" element={<ProtectedRoute><LeaderboardPage /></ProtectedRoute>} />
      <Route path="/creators" element={<ProtectedRoute><CreatorsPage /></ProtectedRoute>} />
      <Route path="/following" element={<ProtectedRoute><FollowingPage /></ProtectedRoute>} />
      <Route path="/games" element={<ProtectedRoute><GamesPage /></ProtectedRoute>} />
      <Route path="/games/:gameId" element={<ProtectedRoute><GameDetailPage /></ProtectedRoute>} />
      <Route path="/profile/:username" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
      <Route path="/my-picks" element={<ProtectedRoute><MyPicksPage /></ProtectedRoute>} />
      <Route path="/my-parlays" element={<ProtectedRoute><ParlaysPage /></ProtectedRoute>} />
      <Route path="/my-unlocked" element={<ProtectedRoute><MyUnlockedPicksPage /></ProtectedRoute>} />
      <Route path="/wallet" element={<ProtectedRoute><WalletPage /></ProtectedRoute>} />
      <Route path="/subscriptions" element={<ProtectedRoute><SubscriptionsPage /></ProtectedRoute>} />
      <Route path="/membership" element={<ProtectedRoute><MembershipPage /></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute><AdminPage /></ProtectedRoute>} />

      <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
      <Route path="/help" element={<ProtectedRoute><HelpPage /></ProtectedRoute>} />

      {/* Catch-all */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ParlayProvider>
          <PageViewTracker />
          <AppRoutes />
          <ParlayBuilder />
        </ParlayProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
