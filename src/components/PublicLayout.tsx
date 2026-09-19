import { type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Logo from './Logo';
import { ShieldCheck, AlertTriangle } from 'lucide-react';

interface PublicLayoutProps {
  children: ReactNode;
}

export default function PublicLayout({ children }: PublicLayoutProps) {
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <div className="min-h-screen bg-ink-950">
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ${
          isHome ? 'bg-transparent' : 'bg-ink-950/95 backdrop-blur-md border-b border-ink-700'
        }`}
      >
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Logo size="sm" linked />
          <nav className="flex items-center gap-6">
            <Link
              to="/signin"
              className="text-sm font-semibold text-ink-200 hover:text-white transition-colors"
            >
              SIGN IN
            </Link>
            <Link
              to="/signup"
              className="px-5 py-2 rounded-lg bg-gradient-gold text-ink-950 text-sm font-bold hover:shadow-gold transition-all duration-200"
            >
              CREATE YOUR PROFILE
            </Link>
          </nav>
        </div>
      </header>
      <main className="pt-16">
        <div key={location.pathname} className="animate-fade-in">
          {children}
        </div>
      </main>
      <footer className="bg-ink-900 border-t border-ink-700 px-6 py-12">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
            <div>
              <Logo size="sm" />
              <p className="mt-3 text-sm text-ink-400 max-w-xs">
                Sports Pick Marketplace. Post your picks. Build your record. See who really knows ball.
              </p>
            </div>
            <div>
              <h4 className="font-display font-bold text-white mb-3 text-sm">IMPORTANT</h4>
              <div className="flex items-start gap-2 text-xs text-ink-400">
                <AlertTriangle size={16} className="text-gold-400 flex-shrink-0 mt-0.5" />
                <p>
                  LockMart is not a sportsbook. LockMart does not accept wagers, facilitate betting, or hold betting funds. NO BETS. JUST PICKS.
                </p>
              </div>
            </div>
            <div>
              <h4 className="font-display font-bold text-white mb-3 text-sm">18+ ONLY</h4>
              <div className="flex items-start gap-2 text-xs text-ink-400">
                <ShieldCheck size={16} className="text-gold-400 flex-shrink-0 mt-0.5" />
                <p>
                  You must be 18 years or older to create a LockMart account. LockMart is a sports pick marketplace where users post, discover, track, and access sports picks.
                </p>
              </div>
            </div>
          </div>
          <div className="pt-8 border-t border-ink-700 text-center text-xs text-ink-500">
            &copy; {new Date().getFullYear()} LockMart. All rights reserved. LockMart is not a sportsbook.
          </div>
        </div>
      </footer>
    </div>
  );
}
