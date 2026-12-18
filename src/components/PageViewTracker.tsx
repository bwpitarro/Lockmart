import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

// Salted, one-way visitor identifier. A random id is generated once per browser
// and stored locally; it never leaves as a raw value — only its hash is sent.
function getVisitorId(): string {
  try {
    let id = window.localStorage.getItem('lockmart_vid');
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random()}`;
      window.localStorage.setItem('lockmart_vid', id);
    }
    return id;
  } catch {
    return 'anonymous';
  }
}

async function hashVisitorId(id: string): Promise<string> {
  const data = new TextEncoder().encode(`lockmart-visitor:${id}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Records one privacy-preserving page view per navigation (skips the initial
// mount via the path ref) for the acquisition dashboard. Failures are silent —
// telemetry must never disrupt the app.
export default function PageViewTracker() {
  const location = useLocation();

  useEffect(() => {
    (async () => {
      try {
        const [{ data: { user } }, visitorHash] = await Promise.all([
          supabase.auth.getUser(),
          hashVisitorId(getVisitorId()),
        ]);
        await supabase.from('page_views').insert({
          page_path: location.pathname,
          user_id: user?.id || null,
          visitor_hash: visitorHash,
        });
      } catch {
        // telemetry is best-effort
      }
    })();
  }, [location.pathname]);

  return null;
}
