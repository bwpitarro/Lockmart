import { useEffect, useState } from 'react';
import { RefreshCw, Loader2, CheckCircle2, AlertTriangle, XCircle, DollarSign, ShieldAlert, HeartCrack, History } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatCurrencyShort } from '@/lib/utils';

const SECURITY_REVIEW_STEPS: Array<{ type: string; title: string; action: string }> = [
  { type: 'rate_limited', title: 'Rate limit tripped', action: 'Review the user\u2019s recent activity. If it looks like automated abuse rather than a fast human, warn or suspend from the Users tab.' },
  { type: 'state_bypass_attempt', title: 'State restriction bypass attempt', action: 'Confirm the user\u2019s state on file, then decide: keep restricted, or contact them via a support ticket if you believe it\u2019s a mistake.' },
  { type: 'grading_manipulation_attempt', title: 'Grading manipulation attempt', action: 'Cross-check the pick\u2019s grading history in the Grading tab. Confirm any corrected results and consider suspending repeat offenders.' },
  { type: 'payment_repeated_failure', title: 'Repeated payment failures', action: 'Usually a card issue, not fraud. If a pattern emerges across cards, review the account in Stripe before suspending.' },
  { type: 'auth_failure_spike', title: 'Login failure spike', action: 'Likely credential stuffing. Verify the account owner via support before making changes; consider forcing a password reset.' },
  { type: 'other', title: 'Other', action: 'Read the detail, then investigate manually. Escalate to outside review if money or account takeover is involved.' },
];

interface ReconSnapshot {
  checked_at: string;
  bundles: { paid_total: number; pending_total: number; paid_amount: number; paid_10s: number; paid_25s: number; paid_missing_intent: number };
  subscriptions: { active_subs: number; invoices_recorded: number; paid_invoice_rows: number };
  unlock_earnings: { ledger_rows: number; ledger_total: number; unlock_rows: number; flat_rate_ok: boolean };
  payouts: { pending: number; approved_processing: number; paid_total: number; paid_amount: number; rejected_failed: number };
  creator_fund: { balance: number; monthly_addition: number };
  refunds_disputes: { failed_transactions: number; refund_review_cases: number; refunds_needing_review: number };
  flags: { paid_credits_without_intent: number; unlock_ledger_mismatch: number; paid_subs_without_invoice: number };
}

interface RetentionSnapshot {
  checked_at: string;
  feedback: { responses: number; avg_score: number | null; low_scores: number };
  funnel: { checkout_starts_30d: number; completed_purchases_30d: number; first_time_buyers: number; repeat_buyers: number };
  cancellations: { canceled_subs_total: number; active_subs: number };
  creators: { total_creators: number; creators_with_subs: number; creators_with_earnings: number; payout_requests_total: number };
}

interface SecurityEventRow {
  id: string;
  user_id: string | null;
  event_type: string;
  detail: string | null;
  created_at: string;
}

function Flag({ count, label }: { count: number; label: string }) {
  const clean = count === 0;
  return (
    <div className={`flex items-center justify-between px-3 py-2 rounded-lg border ${clean ? 'bg-ink-800/50 border-ink-700' : 'bg-error-500/10 border-error-500/30'}`}>
      <span className="text-xs text-ink-300">{label}</span>
      {clean ? (
        <CheckCircle2 size={14} className="text-success-500" />
      ) : (
        <span className="text-xs font-bold text-error-500 flex items-center gap-1"><AlertTriangle size={12} /> {count}</span>
      )}
    </div>
  );
}

function ReconRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-ink-800 last:border-0">
      <span className="text-xs text-ink-400">{label}</span>
      <span className="text-sm text-white font-semibold">{value}</span>
    </div>
  );
}

export default function AdminOpsDashboard() {
  const [recon, setRecon] = useState<ReconSnapshot | null>(null);
  const [retention, setRetention] = useState<RetentionSnapshot | null>(null);
  const [secEvents, setSecEvents] = useState<SecurityEventRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError('');
    const [reconRes, retRes, secRes] = await Promise.all([
      supabase.rpc('get_admin_reconciliation'),
      supabase.rpc('get_admin_retention_report'),
      supabase.rpc('get_admin_security_events', { p_limit: 25 }),
    ]);
    if (reconRes.error || retRes.error || secRes.error) {
      setError('Could not load operations data. Admin access required.');
    }
    if (reconRes.data) setRecon(reconRes.data as unknown as ReconSnapshot);
    if (retRes.data) setRetention(retRes.data as unknown as RetentionSnapshot);
    if (secRes.data) setSecEvents((secRes.data as unknown as SecurityEventRow[]) || []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  if (loading && !recon) {
    return <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>;
  }

  const flags = recon?.flags;
  const anyFlag = flags && (flags.paid_credits_without_intent > 0 || flags.unlock_ledger_mismatch > 0 || flags.paid_subs_without_invoice > 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-display font-black text-xl text-white">OPERATIONS</h2>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}

      {/* FINANCIAL RECONCILIATION */}
      {recon && (
        <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
          <div className="flex items-center gap-2 mb-3">
            <DollarSign size={16} className="text-gold-400" />
            <h3 className="font-display font-bold text-white text-sm tracking-wide">FINANCIAL RECONCILIATION</h3>
          </div>
          <p className="text-xs text-ink-500 mb-3">
            Read-only view. Nothing here changes historical records — discrepancies are flagged for your review.
            Verified {new Date(recon.checked_at).toLocaleTimeString()}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <h4 className="text-xs font-bold text-ink-400 uppercase mb-1">Credit bundles</h4>
              <ReconRow label="Paid purchases" value={recon.bundles.paid_total} />
              <ReconRow label="Paid revenue" value={formatCurrency(Number(recon.bundles.paid_amount))} />
              <ReconRow label="$10 bundles" value={recon.bundles.paid_10s} />
              <ReconRow label="$25 bundles" value={recon.bundles.paid_25s} />
              <ReconRow label="Pending checkout" value={recon.bundles.pending_total} />
            </div>
            <div>
              <h4 className="text-xs font-bold text-ink-400 uppercase mb-1">Creator earnings</h4>
              <ReconRow label="Unlock ledger rows" value={recon.unlock_earnings.ledger_rows} />
              <ReconRow label="Unlock earnings total" value={formatCurrency(Number(recon.unlock_earnings.ledger_total))} />
              <ReconRow
                label="Flat $0.50 rate"
                value={recon.unlock_earnings.flat_rate_ok
                  ? <span className="text-success-500 text-xs">verified</span>
                  : <span className="text-error-500 text-xs">MISMATCH</span>}
              />
              <ReconRow label="Active subscriptions" value={recon.subscriptions.active_subs} />
              <ReconRow label="Paid subscription invoices" value={recon.subscriptions.paid_invoice_rows} />
            </div>
            <div>
              <h4 className="text-xs font-bold text-ink-400 uppercase mb-1">Payouts & fund</h4>
              <ReconRow label="Pending payout requests" value={recon.payouts.pending} />
              <ReconRow label="Paid payouts" value={`${recon.payouts.paid_total} (${formatCurrency(Number(recon.payouts.paid_amount))})`} />
              <ReconRow label="Rejected / failed" value={recon.payouts.rejected_failed} />
              <ReconRow label="Creator Fund balance" value={formatCurrencyShort(Number(recon.creator_fund.balance))} />
              <ReconRow label="Fund monthly addition" value={formatCurrencyShort(Number(recon.creator_fund.monthly_addition))} />
            </div>
          </div>

          <h4 className="text-xs font-bold text-ink-400 uppercase mt-4 mb-2">DISCREPANCY FLAGS</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Flag count={flags?.paid_credits_without_intent ?? 0} label="Paid bundles without a Stripe payment ID" />
            <Flag count={flags?.unlock_ledger_mismatch ?? 0} label="Unlock ledger rows not at $0.50" />
            <Flag count={flags?.paid_subs_without_invoice ?? 0} label="Paid subscriptions without a Stripe invoice" />
          </div>

          <h4 className="text-xs font-bold text-ink-400 uppercase mt-4 mb-2">REFUNDS & DISPUTES</h4>
          <ReconRow label="Refund review cases" value={recon.refunds_disputes.refund_review_cases} />
          <ReconRow label="Awaiting review" value={recon.refunds_disputes.refunds_needing_review} />
          <ReconRow label="Failed / canceled transactions" value={recon.refunds_disputes.failed_transactions} />
        </div>
      )}

      {/* RETENTION & FEEDBACK */}
      {retention && (
        <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
          <div className="flex items-center gap-2 mb-3">
            <HeartCrack size={16} className="text-gold-400" />
            <h3 className="font-display font-bold text-white text-sm tracking-wide">RETENTION & FEEDBACK</h3>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Checkout starts (30d)</div>
              <div className="font-display font-black text-lg text-white">{retention.funnel.checkout_starts_30d}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Completed purchases (30d)</div>
              <div className="font-display font-black text-lg text-white">{retention.funnel.completed_purchases_30d}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">First-time buyers</div>
              <div className="font-display font-black text-lg text-white">{retention.funnel.first_time_buyers}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Repeat buyers</div>
              <div className="font-display font-black text-lg text-white">{retention.funnel.repeat_buyers}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Feedback responses</div>
              <div className="font-display font-black text-lg text-white">{retention.feedback.responses}</div>
              <div className="text-xs text-ink-400">{retention.feedback.avg_score ? `avg ${retention.feedback.avg_score}/5` : 'no ratings yet'}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Canceled subscriptions</div>
              <div className="font-display font-black text-lg text-white">{retention.cancellations.canceled_subs_total}</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Active creators</div>
              <div className="font-display font-black text-lg text-white">{retention.creators.total_creators}</div>
              <div className="text-xs text-ink-400">{retention.creators.creators_with_subs} with subscribers</div>
            </div>
            <div className="p-3 rounded-lg bg-ink-800/50">
              <div className="text-xs text-ink-400 uppercase">Creators earning</div>
              <div className="font-display font-black text-lg text-white">{retention.creators.creators_with_earnings}</div>
              <div className="text-xs text-ink-400">{retention.creators.payout_requests_total} payout requests all-time</div>
            </div>
          </div>
        </div>
      )}

      {/* SECURITY EVENTS */}
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <div className="flex items-center gap-2 mb-3">
          <ShieldAlert size={16} className="text-gold-400" />
          <h3 className="font-display font-bold text-white text-sm tracking-wide">SECURITY EVENTS</h3>
        </div>
        {secEvents.length === 0 ? (
          <p className="text-xs text-ink-500">No security events recorded. Events appear here when rate limits trip, restriction bypasses are attempted, or repeated payment failures occur.</p>
        ) : (
          <div className="space-y-2">
            {secEvents.map((e) => {
              const guidance = SECURITY_REVIEW_STEPS.find((s) => s.type === e.event_type);
              return (
                <div key={e.id} className="p-2 rounded-lg bg-ink-800/50">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{e.event_type.replaceAll('_', ' ')}</span>
                    <span className="text-ink-400">{e.detail ? `${e.detail} · ` : ''}{new Date(e.created_at).toLocaleString()}</span>
                  </div>
                  {guidance && <p className="text-xs text-ink-400 mt-1"><span className="text-gold-400 font-semibold">Review:</span> {guidance.action}</p>}
                </div>
              );
            })}
          </div>
        )}
        <p className="text-xs text-ink-500 mt-3">These events are informational only — nothing changes automatically. Review each one and act through the relevant admin tab.</p>
      </div>
    </div>
  );
}
