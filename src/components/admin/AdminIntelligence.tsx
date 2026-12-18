import { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Loader2, CheckCircle2, AlertTriangle, BellRing, Info, ClipboardList, Zap, FileDown, FileBarChart } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';

interface OpsAlert {
  id: string;
  alert_type: string;
  severity: 'info' | 'warning' | 'critical';
  affected_system: string;
  title: string;
  summary: string;
  detail: Record<string, unknown> | null;
  recommended_action: string;
  status: 'open' | 'acknowledged' | 'resolved';
  created_at: string;
}

interface DailySummary {
  checked_at: string;
  new_users: number;
  new_creators: number;
  new_picks: number;
  picks_graded: number;
  purchases: number;
  purchase_revenue: number;
  failed_transactions: number;
  failed_grading_runs: number;
  pending_payouts: number;
  open_support: number;
  security_events: number;
  open_alerts: number;
}

const SEVERITY_STYLE: Record<string, { border: string; badge: string; icon: typeof Info }> = {
  critical: { border: 'border-error-500/40 bg-error-500/5', badge: 'bg-error-500/20 text-error-500', icon: AlertTriangle },
  warning: { border: 'border-warning-500/40 bg-warning-500/5', badge: 'bg-warning-500/20 text-warning-500', icon: AlertTriangle },
  info: { border: 'border-ink-700 bg-ink-800/40', badge: 'bg-ink-700 text-ink-300', icon: Info },
};

function AlertCard({ alert, onAction }: { alert: OpsAlert; onAction: (id: string, action: 'acknowledge' | 'resolve', note?: string) => void }) {
  const style = SEVERITY_STYLE[alert.severity] ?? SEVERITY_STYLE.info;
  const Icon = style.icon;
  return (
    <div className={`p-4 rounded-xl border ${style.border}`}>
      <div className="flex flex-wrap items-center gap-2 mb-1.5">
        <Icon size={15} className={alert.severity === 'critical' ? 'text-error-500' : alert.severity === 'warning' ? 'text-warning-500' : 'text-ink-300'} />
        <span className="font-semibold text-white text-sm">{alert.title}</span>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${style.badge}`}>{alert.severity}</span>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-ink-800 text-ink-400 uppercase">{alert.affected_system}</span>
        {alert.status !== 'open' && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-ink-800 text-ink-400 uppercase">{alert.status}</span>
        )}
        <span className="text-xs text-ink-500 ml-auto">{new Date(alert.created_at).toLocaleString()}</span>
      </div>
      <p className="text-sm text-ink-300">{alert.summary}</p>
      {alert.recommended_action && (
        <p className="text-xs text-ink-400 mt-1.5"><span className="text-gold-400 font-semibold">Recommended:</span> {alert.recommended_action}</p>
      )}
      {alert.detail && Object.keys(alert.detail).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {Object.entries(alert.detail).map(([k, v]) => (
            <span key={k} className="text-xs text-ink-500">
              {k.replaceAll('_', ' ')}: <span className="text-ink-300 font-semibold">{String(v)}</span>
            </span>
          ))}
        </div>
      )}
      {alert.status === 'open' && (
        <div className="flex gap-2 mt-3">
          <button
            onClick={() => onAction(alert.id, 'acknowledge')}
            className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-xs font-semibold text-ink-300 hover:text-white transition-all"
          >
            Acknowledge
          </button>
          <ResolveButton alertId={alert.id} onAction={onAction} />
        </div>
      )}
      {alert.status === 'acknowledged' && (
        <div className="mt-3">
          <ResolveButton alertId={alert.id} onAction={onAction} />
        </div>
      )}
    </div>
  );
}

function ResolveButton({ alertId, onAction }: { alertId: string; onAction: (id: string, action: 'acknowledge' | 'resolve', note?: string) => void }) {
  const [note, setNote] = useState('');
  const [show, setShow] = useState(false);
  if (!show) {
    return (
      <button
        onClick={() => setShow(true)}
        className="px-3 py-1.5 rounded-lg bg-success-500/10 border border-success-500/30 text-xs font-semibold text-success-500 hover:bg-success-500/20 transition-all"
      >
        Resolve
      </button>
    );
  }
  return (
    <div className="flex gap-2 w-full">
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Required: what was done about this"
        className="flex-1 px-3 py-1.5 rounded-lg bg-ink-900 border border-ink-700 text-white text-xs placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
      />
      <button
        onClick={() => {
          if (note.trim().length >= 3) {
            onAction(alertId, 'resolve', note.trim());
            setShow(false);
          }
        }}
        disabled={note.trim().length < 3}
        className="px-3 py-1.5 rounded-lg bg-success-500/20 text-xs font-semibold text-success-500 disabled:opacity-40 transition-all"
      >
        Confirm
      </button>
    </div>
  );
}

function PulseBox({ label, value, accent }: { label: string; value: string; accent?: 'success' | 'warning' | 'error' }) {
  const color = accent === 'error' ? 'text-error-500' : accent === 'warning' ? 'text-warning-500' : accent === 'success' ? 'text-success-500' : 'text-white';
  return (
    <div className="p-3 rounded-lg bg-ink-800/50">
      <div className="text-xs text-ink-400 uppercase mb-0.5">{label}</div>
      <div className={`font-display font-black text-lg ${color}`}>{value}</div>
    </div>
  );
}

const REPORT_TYPES: Array<{ key: string; label: string }> = [
  { key: 'daily_activity', label: 'Daily activity' },
  { key: 'weekly_growth', label: 'Weekly growth' },
  { key: 'monthly_financial', label: 'Monthly financial' },
  { key: 'creator_acquisition', label: 'Creator acquisition' },
  { key: 'retention', label: 'Retention' },
  { key: 'creator_earnings', label: 'Creator earnings' },
  { key: 'payment_reconciliation', label: 'Payment reconciliation' },
  { key: 'sports_data', label: 'Sports-data reliability' },
];

function flattenJson(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenJson(v as Record<string, unknown>, `${prefix}${k}.`));
    } else {
      out[`${prefix}${k}`] = Array.isArray(v) ? JSON.stringify(v) : String(v);
    }
  }
  return out;
}

function downloadCsv(rows: Array<Record<string, unknown>>, filename: string) {
  if (rows.length === 0) return;
  const flat = rows.map((r) => flattenJson(r));
  const headers = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const escape = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
  const csv = [
    headers.map(escape).join(','),
    ...flat.map((r) => headers.map((h) => escape(r[h] ?? '')).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function ReportsSection() {
  const [reportType, setReportType] = useState('daily_activity');
  const [snapshots, setSnapshots] = useState<Array<{ period_start: string; payload: Record<string, unknown>; created_at: string }>>([]);
  const [snapLoading, setSnapLoading] = useState(false);
  const [snapError, setSnapError] = useState('');
  const [generating, setGenerating] = useState(false);

  const loadSnaps = useCallback(async (type: string) => {
    setSnapLoading(true);
    setSnapError('');
    const { data, error: rpcError } = await supabase.rpc('get_admin_report_snapshots', { p_type: type, p_limit: 30 });
    if (rpcError) setSnapError('Could not load report history.');
    setSnapshots((data as unknown as Array<{ period_start: string; payload: Record<string, unknown>; created_at: string }>) || []);
    setSnapLoading(false);
  }, []);

  useEffect(() => {
    loadSnaps(reportType);
  }, [reportType, loadSnaps]);

  async function generateNow() {
    setGenerating(true);
    setSnapError('');
    const { error: rpcError } = await supabase.rpc('record_admin_report_snapshot', { p_type: reportType });
    setGenerating(false);
    if (rpcError) {
      setSnapError('Could not generate the report. Admin access required.');
      return;
    }
    loadSnaps(reportType);
  }

  const label = REPORT_TYPES.find((r) => r.key === reportType)?.label ?? reportType;

  return (
    <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <FileBarChart size={16} className="text-gold-400" />
        <h3 className="font-display font-bold text-white text-sm tracking-wide">AUTOMATED REPORTS</h3>
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value)}
          className="ml-auto px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs focus:border-gold-400 focus:outline-none"
        >
          {REPORT_TYPES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
        <button
          onClick={generateNow}
          disabled={generating}
          className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-xs font-semibold text-ink-300 hover:text-white transition-all disabled:opacity-50"
        >
          {generating ? 'Generating…' : 'Generate today’s'}
        </button>
      </div>
      <p className="text-xs text-ink-500 mb-3">
        A daily activity snapshot is recorded automatically each morning. All figures are actual records, not estimates —
        notes inside each report state any provider-timing caveats.
      </p>
      {snapError && <p className="text-sm text-error-500 mb-2">{snapError}</p>}
      {snapLoading ? (
        <div className="py-6 text-center"><Loader2 size={18} className="animate-spin mx-auto text-gold-400" /></div>
      ) : snapshots.length === 0 ? (
        <p className="text-sm text-ink-400">No {label} snapshots yet. Generate one to start the history (the daily job fills this automatically for daily activity).</p>
      ) : (
        <div className="space-y-2">
          {snapshots.map((s) => {
            const flat = flattenJson(s.payload);
            return (
              <details key={s.period_start} className="rounded-lg bg-ink-800/50 border border-ink-700">
                <summary className="flex items-center justify-between px-3 py-2 cursor-pointer">
                  <span className="text-sm text-white font-semibold">{s.period_start}</span>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      downloadCsv([s.payload], `${reportType}_${s.period_start}.csv`);
                    }}
                    className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300"
                  >
                    <FileDown size={12} /> CSV
                  </button>
                </summary>
                <div className="px-3 pb-2 grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1">
                  {Object.entries(flat).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between text-xs border-b border-ink-800 py-0.5">
                      <span className="text-ink-400 truncate" title={k}>{k.replaceAll('_', ' ').replaceAll('.', ' · ')}</span>
                      <span className="text-ink-200 font-semibold ml-2 whitespace-nowrap">{v}</span>
                    </div>
                  ))}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminIntelligence() {
  const [alerts, setAlerts] = useState<OpsAlert[]>([]);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [statusFilter, setStatusFilter] = useState('open');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [alertRes, sumRes] = await Promise.all([
      supabase.rpc('get_admin_ops_alerts', { p_status: statusFilter, p_limit: 100 }),
      supabase.rpc('get_admin_daily_summary'),
    ]);
    if (alertRes.error || sumRes.error) {
      setError('Could not load intelligence data. Admin access required.');
    }
    if (alertRes.data) setAlerts((alertRes.data as unknown as OpsAlert[]) || []);
    if (sumRes.data) setSummary(sumRes.data as unknown as DailySummary);
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function runChecks() {
    setRunning(true);
    setMessage(null);
    const { data, error: rpcError } = await supabase.rpc('compute_ops_alerts');
    setRunning(false);
    if (rpcError) {
      setError('The check run failed. Please refresh and try again.');
      return;
    }
    const inserted = typeof data === 'number' ? data : Number(data);
    setMessage(inserted > 0
      ? `Check complete. ${inserted} new alert${inserted !== 1 ? 's' : ''} recorded (each alert type is recorded once per day).`
      : 'Check complete. Everything looks normal — no new alerts. Existing alerts re-check daily.');
    load();
  }

  async function handleAction(id: string, action: 'acknowledge' | 'resolve', note?: string) {
    const { error: rpcError } = await supabase.rpc('admin_resolve_ops_alert', {
      p_id: id,
      p_action: action,
      p_note: action === 'resolve' ? (note ?? '') : null,
    });
    if (rpcError) {
      setError('The update failed. A resolution note of at least 3 characters is required.');
      return;
    }
    load();
  }

  const openCritical = alerts.filter((a) => a.severity === 'critical' && a.status === 'open').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-black text-xl text-white">INTELLIGENCE</h2>
          <p className="text-xs text-ink-500">Data-backed operational signals. Every alert shows the actual records behind it — nothing here is a guess, and nothing changes automatically.</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={runChecks}
            disabled={running}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gradient-gold text-ink-950 text-xs font-bold hover:opacity-90 transition-all disabled:opacity-50"
          >
            <Zap size={13} /> {running ? 'Checking…' : 'Run checks now'}
          </button>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}
      {message && (
        <div className="p-4 rounded-xl bg-success-500/10 border border-success-500/20">
          <p className="text-sm text-success-500">{message}</p>
        </div>
      )}

      {/* PLATFORM PULSE — actual last-24h records */}
      {summary && (
        <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
          <div className="flex items-center gap-2 mb-3">
            <ClipboardList size={16} className="text-gold-400" />
            <h3 className="font-display font-bold text-white text-sm tracking-wide">LAST 24 HOURS</h3>
            <span className="text-xs text-ink-500 ml-auto">actual records as of {new Date(summary.checked_at).toLocaleTimeString()}</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <PulseBox label="New users" value={String(summary.new_users)} accent="success" />
            <PulseBox label="New creators" value={String(summary.new_creators)} />
            <PulseBox label="Picks posted" value={String(summary.new_picks)} />
            <PulseBox label="Picks graded" value={String(summary.picks_graded)} />
            <PulseBox label="Credit purchases" value={String(summary.purchases)} />
            <PulseBox label="Purchase revenue" value={formatCurrency(Number(summary.purchase_revenue))} accent="success" />
            <PulseBox label="Failed transactions" value={String(summary.failed_transactions)} accent={summary.failed_transactions > 0 ? 'warning' : undefined} />
            <PulseBox label="Failed grading runs" value={String(summary.failed_grading_runs)} accent={summary.failed_grading_runs > 0 ? 'error' : undefined} />
            <PulseBox label="Pending payouts" value={String(summary.pending_payouts)} accent={summary.pending_payouts > 0 ? 'warning' : undefined} />
            <PulseBox label="Open support tickets" value={String(summary.open_support)} />
            <PulseBox label="Security events" value={String(summary.security_events)} />
            <PulseBox label="Open alerts" value={String(summary.open_alerts)} accent={openCritical > 0 ? 'error' : undefined} />
          </div>
        </div>
      )}

      {/* REPORTS (§8) */}
      <ReportsSection />

      {/* ALERTS */}
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <BellRing size={16} className="text-gold-400" />
          <h3 className="font-display font-bold text-white text-sm tracking-wide">OPERATIONAL ALERTS</h3>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="ml-auto px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs focus:border-gold-400 focus:outline-none"
          >
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="resolved">Resolved</option>
            <option value="all">All</option>
          </select>
        </div>
        <p className="text-xs text-ink-500 mb-3">
          Scheduled checks run daily; each alert type is recorded at most once per day to prevent flooding. Alerts never modify
          payments, balances, earnings, or accounts — every response is a manual action in the relevant tab.
        </p>
        {loading && alerts.length === 0 ? (
          <div className="py-8 text-center"><Loader2 size={20} className="animate-spin mx-auto text-gold-400" /></div>
        ) : alerts.length === 0 ? (
          <div className="py-8 text-center">
            <CheckCircle2 size={24} className="text-success-500 mx-auto mb-2" />
            <p className="text-sm text-ink-400">No {statusFilter === 'all' ? '' : statusFilter + ' '}alerts.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {alerts.map((a) => (
              <AlertCard key={a.id} alert={a} onAction={handleAction} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
