import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, AlertCircle, Instagram, Twitter, ArrowRight, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { calculateAge } from '@/lib/utils';
import { US_STATES, eligibilityErrorMessage } from '@/lib/eligibility';
import { attachReferralAfterSignup, consumePendingReferral } from '@/lib/creatorLinks';

export default function SignUpPage() {
  const navigate = useNavigate();
  const { signUp, session, loading: authLoading } = useAuth();
  const [step, setStep] = useState<'form' | 'social'>('form');
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    username: '',
    email: '',
    password: '',
    dateOfBirth: '',
    stateCode: '',
    bio: '',
    confirmAge: false,
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && session) {
      navigate('/dashboard', { replace: true });
    }
  }, [session, authLoading, navigate]);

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

    if (!formData.firstName || !formData.lastName || !formData.username || !formData.email || !formData.password || !formData.dateOfBirth) {
      setError('All fields are required.');
      return;
    }

    const age = calculateAge(formData.dateOfBirth);
    if (age < 18) {
      setError('You must be at least 18 years old to create a LockMart account.');
      return;
    }

    if (!formData.stateCode) {
      setError('Please select your state of residence.');
      return;
    }

    if (!formData.confirmAge) {
      setError('Please confirm that you are 18 years of age or older.');
      return;
    }

    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);
    const { error: signUpError } = await signUp(formData.email, formData.password, {
      username: formData.username,
      first_name: formData.firstName,
      last_name: formData.lastName,
      date_of_birth: formData.dateOfBirth,
      state_code: formData.stateCode,
      bio: formData.bio,
    });

    if (signUpError) {
      setError(eligibilityErrorMessage(signUpError) || signUpError);
      setLoading(false);
      return;
    }

    setStep('social');
    setLoading(false);

    const refCode = consumePendingReferral();
    if (refCode) {
      attachReferralAfterSignup(refCode);
    }
  }

  function handleFinish() {
    navigate('/dashboard');
  }

  if (step === 'social') {
    return (
      <div className="min-h-screen bg-ink-950 flex items-center justify-center px-6 py-20">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gold-400/10 border border-gold-400/20 mb-4">
              <ShieldCheck size={32} className="text-gold-400" />
            </div>
            <h1 className="font-display font-black text-3xl text-white mb-2">Welcome to LockMart</h1>
            <p className="text-ink-300">Your profile is created. Connect your social accounts for verification.</p>
          </div>

          <div className="space-y-4 mb-8">
            <SocialConnectButton platform="instagram" />
            <SocialConnectButton platform="x" />
          </div>

          <div className="p-4 rounded-xl bg-ink-800/50 border border-ink-700 mb-6">
            <p className="text-xs text-ink-400 leading-relaxed">
              Social verification establishes account authenticity. It does not guarantee sports-pick performance.
              We use official OAuth authorization — we never store your social-media passwords.
            </p>
          </div>

          <button
            onClick={handleFinish}
            className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold transition-all duration-300 flex items-center justify-center gap-2"
          >
            CONTINUE TO LOCKMART
            <ArrowRight size={20} />
          </button>
          <button
            onClick={handleFinish}
            className="w-full mt-3 py-3 text-ink-400 hover:text-white text-sm font-semibold transition-colors"
          >
            Skip for now
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink-950 flex items-center justify-center px-6 py-20">
      <div className="w-full max-w-md">
        <Link to="/" className="inline-flex items-center gap-2 text-ink-400 hover:text-white mb-6 text-sm">
          <ArrowLeft size={16} />
          Back to home
        </Link>

        <h1 className="font-display font-black text-4xl text-white mb-2">CREATE YOUR PROFILE</h1>
        <p className="text-ink-300 mb-8">Join LockMart. Test your ball knowledge.</p>

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-error-500/10 border border-error-500/20 flex items-start gap-3">
            <AlertCircle size={20} className="text-error-500 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-error-500">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-ink-200 mb-2">First Name</label>
              <input
                type="text"
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
                placeholder="John"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-ink-200 mb-2">Last Name</label>
              <input
                type="text"
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
                placeholder="Smith"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Unique Username</label>
            <input
              type="text"
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
              placeholder="SharpShooter"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Email</label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
              placeholder="you@example.com"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Password</label>
            <input
              type="password"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
              placeholder="Minimum 8 characters"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Date of Birth</label>
            <input
              type="date"
              value={formData.dateOfBirth}
              onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors"
              required
            />
            <p className="mt-2 text-xs text-ink-500">Your date of birth is never publicly displayed.</p>
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">State of Residence</label>
            <select
              value={formData.stateCode}
              onChange={(e) => setFormData({ ...formData, stateCode: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white focus:border-gold-400 focus:outline-none transition-colors"
              required
            >
              <option value="">Select your state…</option>
              {US_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-ink-500">
              LockMart availability varies by state. If LockMart is unavailable where you live, you won’t be able to create an account.
            </p>
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink-200 mb-2">Short Bio (Optional)</label>
            <textarea
              value={formData.bio}
              onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
              rows={3}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 focus:border-gold-400 focus:outline-none transition-colors resize-none"
              placeholder="Tell the LockMart community who you are..."
            />
          </div>

          <label className="flex items-start gap-3 cursor-pointer group">
            <input
              type="checkbox"
              checked={formData.confirmAge}
              onChange={(e) => setFormData({ ...formData, confirmAge: e.target.checked })}
              className="mt-1 w-5 h-5 rounded accent-gold-400"
            />
            <span className="text-sm text-ink-300 group-hover:text-white transition-colors">
              I confirm that I am 18 years of age or older.
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-4 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-lg hover:shadow-gold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Creating profile...' : 'CREATE PROFILE'}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-ink-400">
          Already have an account?{' '}
          <Link to="/signin" className="text-gold-400 hover:text-gold-300 font-semibold">
            Sign in
          </Link>
        </div>

        <div className="mt-8 flex items-center justify-center gap-2 text-xs text-ink-500">
          <ShieldCheck size={14} className="text-gold-400" />
          <span>18+ Only — LockMart is not a sportsbook.</span>
        </div>
      </div>
    </div>
  );
}

function SocialConnectButton({ platform }: { platform: 'instagram' | 'x' }) {
  const [connected, setConnected] = useState(false);
  const isIg = platform === 'instagram';

  return (
    <button
      onClick={() => setConnected(!connected)}
      className={`w-full flex items-center justify-between p-4 rounded-xl border transition-all duration-200 ${
        connected
          ? 'bg-success-500/10 border-success-500/30'
          : 'bg-ink-800 border-ink-700 hover:border-gold-400/30'
      }`}
    >
      <div className="flex items-center gap-3">
        {isIg ? (
          <Instagram size={22} className={connected ? 'text-success-500' : 'text-white'} />
        ) : (
          <Twitter size={22} className={connected ? 'text-success-500' : 'text-white'} />
        )}
        <span className="font-semibold text-white">{isIg ? 'Instagram' : 'X / Twitter'}</span>
      </div>
      {connected ? (
        <span className="text-sm font-semibold text-success-500 flex items-center gap-1">
          ✓ Connected
        </span>
      ) : (
        <span className="text-sm font-semibold text-gold-400">Connect</span>
      )}
    </button>
  );
}
