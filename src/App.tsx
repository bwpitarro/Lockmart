import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { type ReactNode } from 'react';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ParlayProvider } from '@/contexts/ParlayContext';
import AppLayout from '@/components/AppLayout';
import PublicLayout from '@/components/PublicLayout';
import ParlayBuilder from '@/components/ParlayBuilder';
import HomePage from '@/pages/HomePage';
import SignUpPage from '@/pages/SignUpPage';
import SignInPage from '@/pages/SignInPage';
import GamesPage from '@/pages/GamesPage';
import GameDetailPage from '@/pages/GameDetailPage';
import LeaderboardPage from '@/pages/LeaderboardPage';
import ProfilePage from '@/pages/ProfilePage';
import MyPicksPage from '@/pages/MyPicksPage';
import MyUnlockedPicksPage from '@/pages/MyUnlockedPicksPage';
import ParlaysPage from '@/pages/ParlaysPage';
import WalletPage from '@/pages/WalletPage';
import MembershipPage from '@/pages/MembershipPage';
import SubscriptionsPage from '@/pages/SubscriptionsPage';
import AdminPage from '@/pages/AdminPage';
import PickSharePage from '@/pages/PickSharePage';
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

function AppRoutes() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<PublicRoute><HomePage /></PublicRoute>} />
      <Route path="/signup" element={<PublicRoute><SignUpPage /></PublicRoute>} />
      <Route path="/signin" element={<PublicRoute><SignInPage /></PublicRoute>} />
      <Route path="/pick/:pickId" element={<PickSharePage />} />

      {/* Protected routes */}
      <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
      <Route path="/leaderboard" element={<ProtectedRoute><LeaderboardPage /></ProtectedRoute>} />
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

      {/* Settings and Help placeholders */}
      <Route path="/settings" element={<ProtectedRoute><div className="p-8 text-center"><h1 className="font-display font-black text-3xl text-white mb-4">Settings</h1><p className="text-ink-400">Settings page coming soon.</p></div></ProtectedRoute>} />
      <Route path="/help" element={<ProtectedRoute><div className="p-8 text-center"><h1 className="font-display font-black text-3xl text-white mb-4">Help</h1><p className="text-ink-400">Help center coming soon.</p></div></ProtectedRoute>} />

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
          <AppRoutes />
          <ParlayBuilder />
        </ParlayProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
