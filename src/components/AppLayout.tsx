import { type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Layers, Coins } from 'lucide-react';
import Sidebar from './Sidebar';
import NotificationBell from './NotificationBell';
import EligibilityBanner from './EligibilityBanner';
import { useAuth } from '@/contexts/AuthContext';
import { useParlay } from '@/contexts/ParlayContext';

interface AppLayoutProps {
  children: ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const location = useLocation();
  const { profile, creditAccount, loading } = useAuth();
  const { basket, openBuilder, isBuilderOpen } = useParlay();

  if (loading) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 mx-auto mb-4 rounded-full border-4 border-ink-700 border-t-gold-400 animate-spin" />
          <p className="text-ink-400 text-sm">Loading LockMart...</p>
        </div>
      </div>
    );
  }

  const creditsRemaining = creditAccount?.credits_remaining ?? 0;

  return (
    <div className="min-h-screen bg-ink-950">
      <Sidebar />
      <main className="lg:ml-64 pt-14 lg:pt-0 min-h-screen">
        <EligibilityBanner />
        {/* Top ribbon — credits counter */}
        <div className="sticky top-14 lg:top-0 z-20 bg-ink-900/95 backdrop-blur-md border-b border-ink-700 px-4 lg:px-8 h-12 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              to="/membership"
              className="flex items-center gap-2.5 group"
            >
            <div className="flex items-center gap-2">
              <Coins size={15} className="text-gold-400" />
              <span className="text-xs font-bold text-ink-300 uppercase tracking-wider hidden sm:inline">Credits</span>
            </div>
            <div className="w-px h-4 bg-ink-700" />
            <div className="flex items-center gap-1.5">
              <span className={`font-display font-black text-sm ${
                creditsRemaining > 0 ? 'text-white' : 'text-error-500'
              }`}>
                {creditsRemaining}
              </span>
              <span className="text-xs text-ink-400 font-medium">
                pick credits left
              </span>
            </div>
          </Link>
            <NotificationBell />
          </div>
          <Link
            to="/membership"
            className="text-xs text-ink-400 hover:text-gold-400 font-semibold transition-colors"
          >
            {creditsRemaining === 0 ? 'Buy more picks' : 'Buy picks'}
          </Link>
        </div>

        <div key={location.pathname} className="animate-fade-in">
          {children}
        </div>
      </main>

      {/* Floating parlay basket button — visible whenever there are legs and the builder is closed */}
      {basket.length > 0 && !isBuilderOpen && (
        <button
          onClick={openBuilder}
          className="fixed bottom-6 right-6 z-30 flex items-center gap-2 px-5 py-3.5 rounded-full bg-gradient-gold text-ink-950 font-display font-bold text-sm shadow-gold-lg hover:scale-105 transition-transform animate-slide-up"
        >
          <Layers size={18} />
          PARLAY ({basket.length})
        </button>
      )}
    </div>
  );
}
