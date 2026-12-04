import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, Check } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { session, updatePassword, loading: authLoading } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!authLoading && !session) {
      setError('This password reset link is invalid or has expired. Request a new one from the sign-in page.');
    }
  }, [session, authLoading]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    const { error: err } = await updatePassword(password);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    setSuccess(true);
    setTimeout(() => navigate('/dashboard'), 2000);
  }

  return (
    <div className="min-h-screen bg-ink-950 flex items-center justify-center px-6 py-20">
      <div className="w-full max-w-md">
        <Link to="/" className="inline-flex items-center gap-2 text-ink-400 hover:text-white mb-6 text-sm">
          <ArrowLeft size={16} />
          Back to home
        </Link>

        <h1 className="font-display font-black text-4xl text-white mb-2">NEW PASSWORD</h1>
        <p className="text-ink-300 mb-8">Choose a new password for your LockMart account.</p>

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-error-500/10 border border-error-500/20 flex items-start gap-3">
            <AlertCircle size={20} className="text-error-500 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-error-500">{error}</p>
          </div>
        )}

        {success ? (
          <div className="p-4 rounded-xl bg-success-500/10 border border-success-500/20 flex items-start gap-3">
            <Check size={20} className="text-success-500 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-success-500">Password updated. Taking you to your dashboard…</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-ink-200 mb-2">New Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
                placeholder="At least 8 characters"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-ink-200 mb-2">Confirm New Password</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
                placeholder="Re-enter your new password"
                required
              />
            </div>
            <button
              type="submit"
              disabled={saving || !session}
              className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'SAVING...' : 'UPDATE PASSWORD'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
