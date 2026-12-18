import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import Logo from './Logo';

interface SidebarLinkProps {
  to: string;
  icon: string;
  label: string;
  active?: boolean;
  onClick?: () => void;
}

function SidebarLink({ to, icon, label, active, onClick }: SidebarLinkProps) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={`flex items-center gap-3 px-4 py-3 rounded-lg font-semibold text-sm transition-all duration-200 ${
        active
          ? 'bg-gold-400/10 text-gold-400 border-l-2 border-gold-400'
          : 'text-ink-300 hover:text-white hover:bg-ink-800'
      }`}
    >
      <span className="text-lg">{icon}</span>
      {label}
    </Link>
  );
}

export default function Sidebar() {
  const { profile, creditAccount, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const links = [
    { to: '/dashboard', icon: '🏠', label: 'DASHBOARD' },
    { to: '/creators', icon: '🧠', label: 'CREATORS' },
    { to: '/leaderboard', icon: '🏆', label: 'LEADERBOARD' },
    { to: '/following', icon: '👥', label: 'FOLLOWING' },
    { to: '/games', icon: '🏈', label: 'GAMES' },
    { to: '/my-picks', icon: '🔒', label: 'MY PICKS' },
    { to: '/my-parlays', icon: '🎯', label: 'MY PARLAYS' },
    { to: '/my-unlocked', icon: '🔓', label: 'MY UNLOCKED PICKS' },
    { to: '/subscriptions', icon: '⭐', label: 'MY SUBSCRIPTIONS' },
    { to: '/wallet', icon: '💰', label: 'WALLET' },
  ];

  const adminLink = { to: '/admin', icon: '🛡️', label: 'ADMIN' };

  const lowerLinks = [
    { to: '/settings', icon: '⚙️', label: 'Settings' },
    { to: '/help', icon: '❓', label: 'Help' },
  ];

  const sidebarContent = (
    <>
      <div className="px-4 py-6">
        <Logo size="md" linked />
      </div>

      {profile && (
        <Link
          to={`/profile/${profile.username}`}
          onClick={() => setMobileOpen(false)}
          className="mx-4 mb-4 p-3 rounded-xl bg-gradient-card border border-ink-700 hover:border-gold-400/30 transition-all duration-200 group"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 overflow-hidden flex-shrink-0">
              {profile.avatar_url ? (
                <img src={profile.avatar_url} alt={profile.username} className="w-full h-full object-cover" />
              ) : (
                profile.username.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="font-semibold text-sm text-white truncate">
                  @{profile.username}
                </span>
                {profile.is_verified && (
                  <span className="text-gold-400 text-xs">✓</span>
                )}
              </div>
              <div className="text-xs text-ink-400">
                {profile.is_admin ? 'Administrator' : 'Member'}
              </div>
            </div>
          </div>
        </Link>
      )}

      {creditAccount && (
        <div className="mx-4 mb-4 px-3 py-2.5 rounded-xl bg-ink-800/50 border border-ink-700">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-ink-400 uppercase tracking-wider">Pick Credits</span>
            <span className={`font-display font-black text-sm ${
              creditAccount.credits_remaining > 0 ? 'text-gold-400' : 'text-error-500'
            }`}>
              {creditAccount.credits_remaining}
            </span>
          </div>
          {creditAccount.credits_remaining === 0 && (
            <Link
              to="/membership"
              onClick={() => setMobileOpen(false)}
              className="block mt-2 text-xs font-bold text-error-500 hover:text-error-400 transition-colors text-center"
            >
              BUY MORE PICKS →
            </Link>
          )}
        </div>
      )}

      <nav className="flex-1 px-2 space-y-1 overflow-y-auto scrollbar-thin min-h-0">
        {links.map((link) => (
          <SidebarLink
            key={link.to}
            to={link.to}
            icon={link.icon}
            label={link.label}
            onClick={() => setMobileOpen(false)}
          />
        ))}
        {profile?.is_admin && (
          <SidebarLink
            to={adminLink.to}
            icon={adminLink.icon}
            label={adminLink.label}
            onClick={() => setMobileOpen(false)}
          />
        )}
      </nav>

      <div className="px-2 pt-4 mt-4 border-t border-ink-700 space-y-1">
        {lowerLinks.map((link) => (
          <SidebarLink
            key={link.to}
            to={link.to}
            icon={link.icon}
            label={link.label}
            onClick={() => setMobileOpen(false)}
          />
        ))}
        <button
          onClick={() => {
            signOut();
            setMobileOpen(false);
          }}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-lg font-semibold text-sm text-ink-300 hover:text-error-500 hover:bg-ink-800 transition-all duration-200"
        >
          <span className="text-lg">🚪</span>
          Log Out
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 z-50 bg-ink-950/95 backdrop-blur-md border-b border-ink-700 px-4 h-14 flex items-center justify-between">
        <Logo size="sm" linked />
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 text-ink-200 hover:text-white"
        >
          {mobileOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 top-14 z-40 bg-ink-950/95 backdrop-blur-md overflow-y-auto animate-fade-in">
          <div className="flex flex-col min-h-full p-4 space-y-1">
            {profile && (
              <Link
                to={`/profile/${profile.username}`}
                onClick={() => setMobileOpen(false)}
                className="p-3 rounded-xl bg-gradient-card border border-ink-700 mb-2"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 overflow-hidden flex-shrink-0">
                    {profile.avatar_url ? (
                      <img src={profile.avatar_url} alt={profile.username} className="w-full h-full object-cover" />
                    ) : (
                      profile.username.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div>
                    <span className="font-semibold text-sm text-white">@{profile.username}</span>
                    <div className="text-xs text-ink-400">{profile.is_admin ? 'Administrator' : 'Member'}</div>
                  </div>
                </div>
              </Link>
            )}
            {creditAccount && (
              <div className="px-3 py-2.5 rounded-xl bg-ink-800/50 border border-ink-700 mb-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-ink-400 uppercase tracking-wider">Pick Credits</span>
                  <span className={`font-display font-black text-sm ${
                    creditAccount.credits_remaining > 0 ? 'text-gold-400' : 'text-error-500'
                  }`}>
                    {creditAccount.credits_remaining}
                  </span>
                </div>
                {creditAccount.credits_remaining === 0 && (
                  <Link
                    to="/membership"
                    onClick={() => setMobileOpen(false)}
                    className="block mt-2 text-xs font-bold text-error-500 hover:text-error-400 transition-colors text-center"
                  >
                    BUY MORE PICKS →
                  </Link>
                )}
              </div>
            )}
            {links.map((link) => (
              <SidebarLink
                key={link.to}
                to={link.to}
                icon={link.icon}
                label={link.label}
                onClick={() => setMobileOpen(false)}
              />
            ))}
            {profile?.is_admin && (
              <SidebarLink
                to={adminLink.to}
                icon={adminLink.icon}
                label={adminLink.label}
                onClick={() => setMobileOpen(false)}
              />
            )}
            <div className="pt-4 mt-4 border-t border-ink-700 space-y-1">
              {lowerLinks.map((link) => (
                <SidebarLink
                  key={link.to}
                  to={link.to}
                  icon={link.icon}
                  label={link.label}
                  onClick={() => setMobileOpen(false)}
                />
              ))}
              <button
                onClick={() => {
                  signOut();
                  setMobileOpen(false);
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-lg font-semibold text-sm text-ink-300 hover:text-error-500"
              >
                <span className="text-lg">🚪</span>
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-64 fixed left-0 top-0 bottom-0 bg-ink-900 border-r border-ink-700 z-30">
        {sidebarContent}
      </aside>
    </>
  );
}
