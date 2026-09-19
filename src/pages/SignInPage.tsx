import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

export default function SignInPage() {
  const navigate = useNavigate();
  const { signIn, session, profile, loading: authLoading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && session) {
      navigate(profile?.is_admin ? '/admin' : '/dashboard', { replace: true });
    }
  }, [session, profile, authLoading, navigate]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center">
        <div className="w-12 h-12 rounded-full border-4 border-ink-700 border-t-gold-400 animate-spin" />
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('Please enter your email and password.');
      return;
    }

    setLoading(true);
    const { error: signInError } = await signIn(email, password);

    if (signInError) {
      setError(signInError);
      setLoading(false);
      return;
    }

    navigate(profile?.is_admin ? '/admin' : '/dashboard');
  }

  return (
    <div className="min-h-screen bg-ink-950 flex items-center justify-center px-6 py-20">
      <div className="w-full max-w-md">
        <Link to="/" className="inline-flex items-center gap-2 text-ink-400 hover:text-white mb-6 text-sm">
          <ArrowLeft size={16} />
          Back to home
        </Link>

        <h1 className="font-display font-black text-4xl text-white mb-2">SIGN IN</h1>
        <p className="text-ink-300 mb-8">Welcome back to LockMart.</p>

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-error-500/10 border border-error-500/20 flex items-start gap-3">
            <AlertCircle size={20} className="text-error-500 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-error-500">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
              placeholder="you@example.com"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
              placeholder="Enter your password"
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Signing in...' : 'SIGN IN'}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-ink-400">
          Don't have an account?{' '}
          <Link to="/signup" className="text-gold-400 hover:text-gold-300 font-semibold">
            Create your profile
          </Link>
        </div>

        <div className="mt-8 p-4 rounded-xl bg-ink-800/50 border border-ink-700">
          <p className="text-xs font-semibold text-ink-300 mb-2">DEMO ACCOUNTS</p>
          <div className="space-y-1 text-xs text-ink-400">
            <p>SharpShooter — sharpshooter@lockmart.com</p>
            <p>GridironGuru — gridironguru@lockmart.com</p>
            <p>SaintsSharp — saintssharp@lockmart.com</p>
            <p className="mt-1 text-ink-500">Password for all: PrototypePass123!</p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-ink-500">
          <ShieldCheck size={14} className="text-gold-400" />
          <span>18+ Only — LockMart is not a sportsbook.</span>
        </div>
      </div>
    </div>
  );
}
