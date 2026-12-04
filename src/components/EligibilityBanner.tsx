import { useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { UNAVAILABLE_MESSAGE } from '@/lib/eligibility';

const BANNER_KEY = 'lm_state_notice_dismissed_at';
const DISMISS_TTL_MS = 1000 * 60 * 60 * 12; // re-show after 12h

// App-wide compliance notice. Shows when the signed-in user's state is not
// available (per the server-side eligibility engine) or their account is
// restricted. Server-side enforcement applies regardless of this banner.
export default function EligibilityBanner() {
  const { session, eligibility, refreshEligibility } = useAuth();
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(BANNER_KEY);
      if (raw) setDismissedAt(Number(raw));
    } catch {
      // localStorage unavailable — banner simply always shows
    }
  }, []);

  useEffect(() => {
    if (session) refreshEligibility();
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!session || !eligibility) return null;

  const isStateBlocked = ['STATE_UNAVAILABLE', 'STATE_UNKNOWN', 'STATE_UNCERTAIN', 'STATE_UNVERIFIED'].includes(
    eligibility.code
  );
  const isRestricted = !!eligibility.restricted;
  if (!isStateBlocked && !isRestricted) return null;

  if (dismissedAt && Date.now() - dismissedAt < DISMISS_TTL_MS) return null;

  const message = isRestricted
    ? 'Your account is currently restricted. Contact support if you believe this is a mistake.'
    : eligibility.code === 'STATE_UNCERTAIN' || eligibility.code === 'STATE_UNVERIFIED'
      ? `${UNAVAILABLE_MESSAGE} Contact support to confirm your state.`
      : UNAVAILABLE_MESSAGE;

  function handleDismiss() {
    const now = Date.now();
    setDismissedAt(now);
    try {
      window.localStorage.setItem(BANNER_KEY, String(now));
    } catch {
      // ignore
    }
  }

  return (
    <div className="bg-error-500/10 border-b border-error-500/20">
      <div className="max-w-6xl mx-auto px-4 py-3 flex items-start gap-3">
        <ShieldAlert size={18} className="text-error-500 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-error-500 flex-1">{message}</p>
        <button onClick={handleDismiss} className="text-ink-400 hover:text-white transition-colors" aria-label="Dismiss">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
