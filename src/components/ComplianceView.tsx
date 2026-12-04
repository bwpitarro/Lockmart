import { useEffect, useState } from 'react';
import { ShieldAlert, Loader2, CheckCircle2, AlertTriangle, Ban, RotateCcw, MapPin, History } from 'lucide-react';
import { US_STATES } from '@/lib/eligibility';

export interface ComplianceStateRow {
  id: string;
  state_name: string;
  state_code: string;
  platform: boolean;
  new_users: boolean;
  subscriptions: boolean;
  picks: boolean;
  creator_payouts: boolean;
  game_lines: boolean;
  submitted_picks: boolean;
  creator_fund_accrual: boolean;
  withdrawals: boolean;
}

export interface ComplianceOverview {
  states: ComplianceStateRow[];
  uncertain_users: Array<{ user_id: string; username: string; email: string; is_creator: boolean }>;
  underage_users: Array<{ user_id: string; username: string; email: string; date_of_birth: string }>;
  restricted_users: Array<{ user_id: string; username: string; email: string; restricted_at: string; restricted_reason: string }>;
  open_reviews: Array<{ id: string; user_id: string; username: string | null; email: string | null; kind: string; reason: string; created_at: string }>;
  audit_log: Array<{ id?: string; state_name?: string; field_changed?: string; previous_status?: string; new_status?: string; admin_user?: string; reason?: string; created_at?: string }>;
}

interface PendingAction {
  title: string;
  description: string;
  run: (reason: string) => Promise<void>;
}

interface ComplianceViewProps {
  compliance: ComplianceOverview | null;
  loading: boolean;
  busy: boolean;
  message: string | null;
  error: string;
  onLoad: () => void;
  onToggleState: (stateCode: string, field: string, value: boolean, reason: string) => Promise<void>;
  onRestrict: (userId: string, reason: string) => Promise<void>;
  onRestore: (userId: string, reason: string) => Promise<void>;
  onSetState: (userId: string, stateCode: string, reason: string) => Promise<void>;
  onResolveReview: (reviewId: string, note: string) => Promise<void>;
}

const FLAG_FIELDS: Array<{ key: keyof Omit<ComplianceStateRow, 'id' | 'state_name' | 'state_code'>; label: string }> = [
  { key: 'platform', label: 'Platform' },
  { key: 'new_users', label: 'New Users' },
  { key: 'subscriptions', label: 'Subs' },
  { key: 'picks', label: 'Picks' },
  { key: 'creator_payouts', label: 'Payouts' },
  { key: 'withdrawals', label: 'Withdrawals' },
  { key: 'creator_fund_accrual', label: 'Fund' },
  { key: 'game_lines', label: 'Lines' },
  { key: 'submitted_picks', label: 'Grading' },
];

export default function ComplianceView(props: ComplianceViewProps) {
  const { compliance, loading, busy, message, error, onLoad } = props;
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState('');
  const [statePick, setStatePick] = useState<{ userId: string; username: string; code: string } | null>(null);

  useEffect(() => {
    if (!compliance) onLoad();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function openAction(title: string, description: string, run: (r: string) => Promise<void>) {
    setPending({ title, description, run });
    setReason('');
  }

  const states = compliance?.states || [];
  const availableCount = states.filter((s) => s.platform).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatBox label="States Available" value={`${availableCount}/${states.length}`} />
        <StatBox label="State Uncertain" value={String(compliance?.uncertain_users.length ?? 0)} accent="warning" />
        <StatBox label="Underage Found" value={String(compliance?.underage_users.length ?? 0)} accent="error" />
        <StatBox label="Restricted" value={String(compliance?.restricted_users.length ?? 0)} accent="error" />
        <StatBox label="Open Reviews" value={String(compliance?.open_reviews.length ?? 0)} accent="warning" />
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-success-500/10 border border-success-500/30 flex items-center gap-2">
          <CheckCircle2 size={16} className="text-success-500" />
          <span className="text-sm text-success-500">{message}</span>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}

      {/* 50-state control */}
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display font-bold text-white">STATE AVAILABILITY (50 STATES + DC)</h3>
          {loading && <Loader2 size={16} className="animate-spin text-ink-400" />}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-bold text-ink-400 uppercase tracking-wider border-b border-ink-700">
                <th className="text-left py-2 px-2">State</th>
                {FLAG_FIELDS.map((f) => (
                  <th key={f.key} className="text-center py-2 px-1">{f.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {states.map((s) => (
                <tr key={s.id} className="border-b border-ink-800 hover:bg-ink-800/30">
                  <td className="py-2 px-2 font-semibold text-white whitespace-nowrap">
                    {s.state_name} <span className="text-ink-500 text-xs">{s.state_code}</span>
                  </td>
                  {FLAG_FIELDS.map((f) => {
                    const on = s[f.key] as boolean;
                    return (
                      <td key={f.key} className="text-center">
                        <button
                          disabled={busy}
                          onClick={() =>
                            openAction(
                              `${on ? 'Disable' : 'Enable'} ${f.label} in ${s.state_name}`,
                              on
                                ? `Users in ${s.state_name} lose ${f.label.toLowerCase()} access at their next action. Existing data, picks, and earnings are preserved.`
                                : `Users in ${s.state_name} regain ${f.label.toLowerCase()} access immediately.`,
                              (r) => props.onToggleState(s.state_code, f.key, !on, r)
                            )
                          }
                          className={`px-2 py-0.5 rounded text-xs font-bold transition-all hover:opacity-80 disabled:opacity-40 ${
                            on ? 'bg-success-500/20 text-success-500' : 'bg-error-500/20 text-error-500'
                          }`}
                        >
                          {on ? 'ON' : 'OFF'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <QueueCard
          title="STATE UNCERTAIN USERS"
          icon={<MapPin size={16} className="text-warning-500" />}
          empty="No users with an unknown state."
          rows={compliance?.uncertain_users || []}
          renderRow={(u) => (
            <div key={u.user_id} className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800/50 text-sm">
              <div>
                <div className="font-semibold text-white">@{u.username}</div>
                <div className="text-xs text-ink-400">{u.email}{u.is_creator ? ' — creator' : ''}</div>
              </div>
              <button
                onClick={() => setStatePick({ userId: u.user_id, username: u.username, code: '' })}
                className="px-3 py-1.5 rounded-lg bg-gold-400/20 text-gold-400 text-xs font-bold hover:bg-gold-400/30 transition-all"
              >
                SET STATE
              </button>
            </div>
          )}
        />

        <QueueCard
          title="RESTRICTED ACCOUNTS"
          icon={<Ban size={16} className="text-error-500" />}
          empty="No restricted accounts."
          rows={compliance?.restricted_users || []}
          renderRow={(u) => (
            <div key={u.user_id} className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800/50 text-sm">
              <div className="min-w-0">
                <div className="font-semibold text-white">@{u.username}</div>
                <div className="text-xs text-ink-400 truncate">{u.restricted_reason}</div>
              </div>
              <button
                onClick={() =>
                  openAction(
                    `Restore @${u.username}`,
                    'The account regains full access immediately.',
                    (r) => props.onRestore(u.user_id, r)
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-success-500/20 text-success-500 text-xs font-bold hover:bg-success-500/30 transition-all flex-shrink-0 ml-2 flex items-center gap-1"
              >
                <RotateCcw size={12} /> RESTORE
              </button>
            </div>
          )}
        />

        <QueueCard
          title="UNDERAGE / DOB ISSUES"
          icon={<AlertTriangle size={16} className="text-error-500" />}
          empty="No underage accounts detected."
          rows={compliance?.underage_users || []}
          renderRow={(u) => (
            <div key={u.user_id} className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800/50 text-sm">
              <div>
                <div className="font-semibold text-white">@{u.username}</div>
                <div className="text-xs text-ink-400">DOB {u.date_of_birth}</div>
              </div>
              <button
                onClick={() =>
                  openAction(
                    `Restrict @${u.username}`,
                    'A restricted account cannot buy, subscribe, post, unlock, or withdraw. All data is preserved.',
                    (r) => props.onRestrict(u.user_id, r)
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-error-500/20 text-error-500 text-xs font-bold hover:bg-error-500/30 transition-all"
              >
                RESTRICT
              </button>
            </div>
          )}
        />

        <QueueCard
          title="OPEN FLAGGED REVIEWS"
          icon={<ShieldAlert size={16} className="text-warning-500" />}
          empty="No open reviews."
          rows={compliance?.open_reviews || []}
          renderRow={(r) => (
            <div key={r.id} className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800/50 text-sm">
              <div className="min-w-0">
                <div className="font-semibold text-white">@{r.username ?? 'unknown'} — {r.kind.replace(/_/g, ' ')}</div>
                <div className="text-xs text-ink-400 truncate">{r.reason}</div>
              </div>
              <button
                onClick={() =>
                  openAction(
                    'Resolve review',
                    `@${r.username ?? 'unknown'} — ${r.kind.replace(/_/g, ' ')}: ${r.reason}`,
                    (note) => props.onResolveReview(r.id, note)
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-ink-700 text-ink-200 text-xs font-bold hover:text-white transition-all flex-shrink-0 ml-2"
              >
                RESOLVE
              </button>
            </div>
          )}
        />
      </div>

      {/* Audit log */}
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <h3 className="font-display font-bold text-white mb-3 flex items-center gap-2">
          <History size={16} className="text-gold-400" /> CHANGE HISTORY (WHO / WHEN / WHY)
        </h3>
        <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-thin">
          {(compliance?.audit_log || []).length === 0 ? (
            <p className="text-ink-400 text-sm">No audit entries yet.</p>
          ) : (
            (compliance?.audit_log || []).map((log, i) => (
              <div key={log.id ?? i} className="flex items-center justify-between p-2 rounded-lg bg-ink-800/50 text-xs">
                <div>
                  <span className="font-semibold text-white">{log.state_name}</span>
                  <span className="text-ink-400 ml-2">{log.field_changed}</span>
                  <span className="text-error-500 ml-2">{log.previous_status}</span>
                  <span className="text-ink-500 mx-1">→</span>
                  <span className="text-success-500">{log.new_status}</span>
                  {log.reason && <span className="text-ink-500 ml-2 italic">"{log.reason}"</span>}
                  {log.admin_user && <span className="text-gold-400 ml-2">by {log.admin_user}</span>}
                </div>
                <div className="text-ink-500">
                  {log.created_at ? new Date(log.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Reason modal */}
      {pending && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-ink-950/80 backdrop-blur-sm" onClick={() => setPending(null)}>
          <div className="w-full max-w-md rounded-2xl bg-ink-900 border border-gold-400/30 p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display font-bold text-xl text-white mb-2">{pending.title}</h3>
            <p className="text-sm text-ink-300 mb-4">{pending.description}</p>
            <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Reason (required, logged with your name and the date)</label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this change being made?"
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-sm placeholder-ink-500 focus:border-gold-400 focus:outline-none resize-none"
            />
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPending(null)} className="flex-1 py-3 rounded-xl bg-ink-800 text-ink-300 font-semibold hover:text-white transition-all">
                Cancel
              </button>
              <button
                disabled={busy || reason.trim().length < 3}
                onClick={async () => {
                  await pending.run(reason.trim());
                  setPending(null);
                }}
                className="flex-1 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold disabled:opacity-40 transition-all"
              >
                {busy ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'CONFIRM'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Set-user-state modal */}
      {statePick && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-ink-950/80 backdrop-blur-sm" onClick={() => setStatePick(null)}>
          <div className="w-full max-w-md rounded-2xl bg-ink-900 border border-gold-400/30 p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display font-bold text-xl text-white mb-2">Set state for @{statePick.username}</h3>
            <p className="text-sm text-ink-300 mb-4">
              Confirming the user's state resolves their open compliance reviews and enables payouts if the state allows them.
            </p>
            <select
              value={statePick.code}
              onChange={(e) => setStatePick({ ...statePick, code: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
            >
              <option value="">Select state…</option>
              {US_STATES.map((s) => (
                <option key={s.code} value={s.code}>{s.name}</option>
              ))}
            </select>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (required)"
              className="w-full mt-3 px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white text-sm placeholder-ink-500 focus:border-gold-400 focus:outline-none resize-none"
            />
            <div className="flex gap-2 mt-4">
              <button onClick={() => setStatePick(null)} className="flex-1 py-3 rounded-xl bg-ink-800 text-ink-300 font-semibold hover:text-white transition-all">
                Cancel
              </button>
              <button
                disabled={busy || !statePick.code || reason.trim().length < 3}
                onClick={async () => {
                  await props.onSetState(statePick.userId, statePick.code, reason.trim());
                  setStatePick(null);
                }}
                className="flex-1 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold disabled:opacity-40 transition-all"
              >
                {busy ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'CONFIRM'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatBox({ label, value, accent }: { label: string; value: string; accent?: 'gold' | 'error' | 'warning' }) {
  return (
    <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
      <div className="text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1">{label}</div>
      <div className={`font-display font-black text-2xl ${accent === 'gold' ? 'text-gold-400' : accent === 'error' ? 'text-error-500' : accent === 'warning' ? 'text-warning-500' : 'text-white'}`}>
        {value}
      </div>
    </div>
  );
}

function QueueCard<T>({ title, icon, empty, rows, renderRow }: {
  title: string;
  icon: React.ReactNode;
  empty: string;
  rows: T[];
  renderRow: (row: T) => React.ReactNode;
}) {
  return (
    <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
      <h3 className="font-display font-bold text-white mb-3 flex items-center gap-2">{icon} {title}</h3>
      {rows.length === 0 ? (
        <p className="text-ink-400 text-sm">{empty}</p>
      ) : (
        <div className="space-y-2 max-h-56 overflow-y-auto scrollbar-thin">
          {rows.map((row) => renderRow(row))}
        </div>
      )}
    </div>
  );
}
