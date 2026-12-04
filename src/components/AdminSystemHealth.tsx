import { useEffect, useState } from 'react';
import { Activity, Loader2, Database, ShieldCheck, RefreshCw, CreditCard, Users, Mail, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface HealthRun {
  run_id: string;
  status: string;
  graded_count: number;
  pending_count: number;
  trigger_source: string;
  started_at: string;
  finished_at: string | null;
  error_message: string | null;
}

interface HealthSnapshot {
  database: { checked_at: string; users: number; picks: number; unlocked_picks: number; games: number };
  grading: { recent_runs: HealthRun[] | null; last_successful_run: string | null; hours_since_success: number | null };
  odds_data: { cache_entries: number; last_fetch: string | null; minutes_since_fetch: number | null };
  payments: { webhook_events_24h: number; last_webhook_event: string | null; pending_payout_requests: number; failed_transactions_24h: number };
  growth: { link_events_24h: number; notifications_24h: number };
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.floor(hrs / 24)} d ago`;
}

function StatusDot({ ok, warn, label }: { ok: boolean; warn?: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold">
      {ok ? (
        <><CheckCircle2 size={13} className="text-success-500" /> <span className="text-success-500">{label}</span></>
      ) : warn ? (
        <><AlertTriangle size={13} className="text-warning-500" /> <span className="text-warning-500">{label}</span></>
      ) : (
        <><XCircle size={13} className="text-error-500" /> <span className="text-error-500">{label}</span></>
      )}
    </span>
  );
}

function Panel({ icon: Icon, title, children }: { icon: typeof Database; title: string; children: React.ReactNode }) {
  return (
    <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
      <div className="flex items-center gap-2 mb-3">
        <Icon size={16} className="text-gold-400" />
        <h3 className="font-display font-bold text-white text-sm tracking-wide">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-ink-800 last:border-0">
      <span className="text-xs text-ink-400">{label}</span>
      <span className="text-sm text-white font-semibold">{value}</span>
    </div>
  );
}

const COST_TIERS = [
  { users: 500, infra: 25, notes: 'Free-tier edges; base odds plan' },
  { users: 2500, infra: 50, notes: 'Supabase Pro usage bursts; odds plan tier 1' },
  { users: 10000, infra: 125, notes: 'DB compute bump; odds plan tier 2' },
  { users: 25000, infra: 300, notes: 'Read replica likely needed; odds plan tier 3' },
  { users: 50000, infra: 600, notes: 'Dedicated compute + storage tier' },
];

export default function AdminSystemHealth() {
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('admin_system_health');
    if (rpcError) {
      setError('Could not load system health. Admin access required.');
      setHealth(null);
    } else if (data) {
      setHealth(data as unknown as HealthSnapshot);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  if (loading && !health) {
    return (
      <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
        <p className="text-sm text-error-500">{error}</p>
      </div>
    );
  }

  if (!health) return null;

  const gradingOk = health.grading.hours_since_success !== null && health.grading.hours_since_success < 1;
  const oddsOk = health.odds_data.minutes_since_fetch !== null && health.odds_data.minutes_since_fetch < 120;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity size={18} className="text-gold-400" />
          <h2 className="font-display font-black text-xl text-white">SYSTEM HEALTH</h2>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Panel icon={Database} title="DATABASE">
          <Row label="Registered users" value={health.database.users.toLocaleString()} />
          <Row label="Picks stored" value={health.database.picks.toLocaleString()} />
          <Row label="Unlocked picks" value={health.database.unlocked_picks.toLocaleString()} />
          <Row label="Games tracked" value={health.database.games.toLocaleString()} />
          <div className="mt-2"><StatusDot ok label="Reachable" /></div>
        </Panel>

        <Panel icon={ShieldCheck} title="GRADING SCHEDULER">
          <Row
            label="Last successful run"
            value={gradingOk ? timeAgo(health.grading.last_successful_run) : (health.grading.last_successful_run ? timeAgo(health.grading.last_successful_run) : 'never')}
          />
          <Row label="Hours since success" value={health.grading.hours_since_success ?? '—'} />
          {health.grading.recent_runs && health.grading.recent_runs.length > 0 && (
            <div className="mt-2 space-y-1">
              {health.grading.recent_runs.slice(0, 3).map((r) => (
                <div key={r.run_id} className="flex items-center justify-between text-xs">
                  <span className="text-ink-400">{r.trigger_source} · {timeAgo(r.started_at)}</span>
                  <StatusDot
                    ok={r.status === 'success'}
                    warn={r.status !== 'success'}
                    label={r.status === 'success' ? `${r.graded_count} graded` : r.status}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="mt-2">
            <StatusDot
              ok={gradingOk}
              warn={health.grading.hours_since_success !== null && health.grading.hours_since_success < 6}
              label={gradingOk ? 'On schedule' : health.grading.hours_since_success === null ? 'No runs recorded' : 'Behind schedule'}
            />
          </div>
        </Panel>

        <Panel icon={RefreshCw} title="ODDS DATA">
          <Row label="Cache entries" value={health.odds_data.cache_entries.toLocaleString()} />
          <Row label="Last provider fetch" value={timeAgo(health.odds_data.last_fetch)} />
          <Row label="Minutes since fetch" value={health.odds_data.minutes_since_fetch ?? '—'} />
          <div className="mt-2"><StatusDot ok={oddsOk} warn={health.odds_data.minutes_since_fetch !== null} label={oddsOk ? 'Fresh' : 'Stale — edge function serves last-known odds'} /></div>
        </Panel>

        <Panel icon={CreditCard} title="PAYMENTS / STRIPE WEBHOOKS">
          <Row label="Webhook events (24h)" value={health.payments.webhook_events_24h.toLocaleString()} />
          <Row label="Last webhook event" value={timeAgo(health.payments.last_webhook_event)} />
          <Row label="Pending payout requests" value={health.payments.pending_payout_requests.toLocaleString()} />
          <Row label="Failed transactions (24h)" value={health.payments.failed_transactions_24h.toLocaleString()} />
          <div className="mt-2"><StatusDot ok label="Webhook processing active" /></div>
        </Panel>

        <Panel icon={Users} title="GROWTH SIGNALS (24H)">
          <Row label="Share-link events" value={health.growth.link_events_24h.toLocaleString()} />
          <Row label="Notifications sent" value={health.growth.notifications_24h.toLocaleString()} />
        </Panel>

        <Panel icon={Mail} title="EMAIL">
          <Row label="Provider" value="Not configured" />
          <p className="text-xs text-ink-500 mt-2">
            No transactional email provider is set up, so email health cannot be monitored. Auth emails use
            Supabase's built-in sender. Add a provider before relying on outbound mail.
          </p>
        </Panel>
      </div>

      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <h3 className="font-display font-bold text-white text-sm tracking-wide mb-2">INCIDENT RESPONSE RUNBOOK</h3>
        <ul className="text-xs text-ink-400 space-y-2 list-disc pl-4 leading-relaxed">
          <li><span className="text-ink-300 font-semibold">Identify:</span> this page is the first stop — a red "Behind schedule" grading panel, stale odds, or a spike in failed transactions signals an incident. The Stripe dashboard covers payment-side failures.</li>
          <li><span className="text-ink-300 font-semibold">Investigate:</span> the Grading tab shows the last 10 run outcomes with error messages; the Payouts tab shows failed payout attempts; edge function logs (Supabase dashboard) cover odds and webhook failures.</li>
          <li><span className="text-ink-300 font-semibold">Contain:</span> grading and odds run independently — if odds misbehave, the games page already serves last-known odds labeled with their age. Payment flow can be paused per-state on the Compliance tab (platform toggle) without touching user data.</li>
          <li><span className="text-ink-300 font-semibold">Restore:</span> fix the underlying failure, then use Refresh here. Never delete ledger, grading-history, or audit rows to "reset" a problem — corrections are append-only by design.</li>
          <li><span className="text-ink-300 font-semibold">Escalate:</span> support requests land in the Support tab; users are told to file there. Payment disputes appear as refund review cases automatically.</li>
        </ul>
      </div>

      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <h3 className="font-display font-bold text-white text-sm tracking-wide mb-2">COST OUTLOOK (ILLUSTRATIVE)</h3>
        <p className="text-xs text-ink-500 mb-4">
          These are planning estimates only — not a billing statement and not a commitment. Monthly infrastructure
          cost scales with usage; payment processing (~2.9% + $0.30 per charge) scales with revenue, not user count.
          No paid upgrades have been made or approved.
        </p>
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-400 border-b border-ink-700">
                <th className="pb-2 pr-4 font-semibold">Registered users</th>
                <th className="pb-2 pr-4 font-semibold">Est. infra / month</th>
                <th className="pb-2 font-semibold">What changes</th>
              </tr>
            </thead>
            <tbody>
              {COST_TIERS.map((t) => (
                <tr key={t.users} className="border-b border-ink-800 last:border-0">
                  <td className="py-2 pr-4 text-white font-bold">{t.users.toLocaleString()}</td>
                  <td className="py-2 pr-4 text-gradient-gold font-bold">${t.infra}–${t.infra * 2}</td>
                  <td className="py-2 text-ink-300 text-xs">{t.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink-500 mt-3">
          Assumptions: current usage patterns (odds refresh cadence, grading every 5 minutes, per-user rows as
          observed today), Stripe billed separately per transaction, and no caching or partitioning changes.
          Ranges are wide on purpose — actual costs depend on real usage mix.
        </p>
      </div>
    </div>
  );
}
