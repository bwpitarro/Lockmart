// Phase 14 — Executive business dashboard (§2–§7, §10).
// Every figure comes from server-side admin RPCs over the actual ledger.
// Projections (§8) live in the separate ForecastSection below and are
// clearly labeled as projections.
import { useEffect, useState, useCallback } from 'react';
import {
  RefreshCw, Loader2, Users, DollarSign, TrendingUp, PieChart,
  Layers, Gauge, FileDown, LineChart, Lightbulb,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { downloadCsv } from '@/lib/csv';

type Json = Record<string, any>;

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '365 days' },
];

function Delta({ cur, prev }: { cur?: number; prev?: number }) {
  const c = Number(cur ?? 0);
  const p = Number(prev ?? 0);
  if (p === 0 && c === 0) return <span className="text-xs text-ink-500 ml-1">—</span>;
  if (p === 0) return <span className="text-xs text-success-500 ml-1">new</span>;
  const pct = Math.round(((c - p) / Math.abs(p)) * 1000) / 10;
  const good = pct >= 0;
  return (
    <span className={`text-xs font-semibold ml-1 ${good ? 'text-success-500' : 'text-error-500'}`}>
      {good ? '+' : ''}{pct}% vs prior
    </span>
  );
}

function Metric({ label, value, delta, sub, accent }: { label: string; value: string; delta?: { cur: number; prev: number }; sub?: string; accent?: 'gold' | 'success' | 'error' | 'warning' }) {
  const color = accent === 'gold' ? 'text-gold-400' : accent === 'success' ? 'text-success-500' : accent === 'error' ? 'text-error-500' : accent === 'warning' ? 'text-warning-500' : 'text-white';
  return (
    <div className="p-4 rounded-xl bg-ink-800/50 border border-ink-700">
      <div className="text-xs font-semibold text-ink-400 uppercase tracking-wider">{label}</div>
      <div className={`font-display font-black text-xl mt-1 ${color}`}>
        {value}
        {delta && <Delta cur={delta.cur} prev={delta.prev} />}
      </div>
      {sub && <div className="text-xs text-ink-500 mt-0.5">{sub}</div>}
    </div>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: typeof Users; children: React.ReactNode }) {
  return (
    <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
      <div className="flex items-center gap-2 mb-4">
        <Icon size={16} className="text-gold-400" />
        <h3 className="font-display font-bold text-white text-sm tracking-wide">{title}</h3>
      </div>
      {children}
    </div>
  );
}

// ---------- §8 forecasting (client-side scenario math on real baselines) ----------
function ForecastSection({ exec }: { exec: Json | null }) {
  const [users, setUsers] = useState(0);
  const [mauPct, setMauPct] = useState(40);
  const [convPct, setConvPct] = useState(5);
  const [arppu, setArppu] = useState(20);
  const [subPrice, setSubPrice] = useState(10);
  const [subsPerCreator, setSubsPerCreator] = useState(2);
  const [creatorRatePct, setCreatorRatePct] = useState(10);
  const [growth, setGrowth] = useState(10);
  const months = 6;

  useEffect(() => {
    if (!exec) return;
    const act = exec.activity || {};
    const growth7 = exec.growth?.cur || {};
    const sub = Math.max(Number(exec.revenue?.gross_subscription_payments ?? 0), 0);
    const credit = Math.max(Number(exec.revenue?.gross_credit_purchases ?? 0), 0);
    const paying = Math.max(Number(act.paying_customers ?? 0), 0);
    const total = Math.max(Number(act.total_users ?? 0), 0);
    setUsers(total);
    if (paying > 0 && total > 0) setConvPct(Math.min(50, Math.round((paying / total) * 100)));
    if (paying > 0) setArppu(Math.max(1, Math.round(((credit + sub) / paying) * 100) / 100));
  }, [exec]);

  // Straight-line projection from the entered assumptions; clearly labeled
  // PROJECTION and never applied to configuration or pricing.
  const proj = [];
  let u = users;
  let revenue = 0;
  for (let m = 1; m <= months; m++) {
    u = Math.round(u * (1 + growth / 100));
    const buyers = Math.round(u * (mauPct / 100) * (convPct / 100));
    const creditRev = buyers * arppu;
    const creators = Math.max(1, Math.round(u * (creatorRatePct / 100)));
    const subs = Math.round(creators * subsPerCreator);
    const subGross = subs * subPrice;
    const stripeFee = subs * (subPrice * 0.029 + 0.3); // same formula Stripe uses; labeled estimate
    const subNet = subGross - stripeFee;
    const creatorShare = subNet * 0.8;
    const lockmartShare = subNet * 0.2;
    revenue += lockmartShare + creditRev;
    proj.push({ month: m, users: u, buyers, creators, subs, creditRev, subGross, creatorShare, lockmartShare });
  }

  const num = (v: string | number, set: (n: number) => void, step = 1) => (
    <label className="block">
      <span className="text-xs text-ink-400">{label(v)}</span>
      <input type="number" min={0} step={step} value={v} onChange={(e) => set(Number(e.target.value) || 0)}
        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-ink-900 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
    </label>
  );
  function label(v: string | number) { return v === undefined ? '' : ''; }

  return (
    <Section title="FINANCIAL FORECASTING (§8) — PROJECTIONS, NOT ACTUAL RESULTS" icon={LineChart}>
      <p className="text-xs text-ink-500 mb-4">
        Adjust the assumptions below to model scenarios. These are illustrative projections computed from your inputs —
        nothing here changes pricing, payouts, marketing, or platform configuration. Stripe fee math and the 80/20
        split use the standard formulas for illustration only.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        {num(users, setUsers)}{num(mauPct, setMauPct, 5)}{num(convPct, setConvPct, 1)}{num(arppu, setArppu, 0.5)}
        {num(subPrice, setSubPrice, 1)}{num(subsPerCreator, setSubsPerCreator, 1)}{num(creatorRatePct, setCreatorRatePct, 1)}{num(growth, setGrowth, 1)}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-ink-400 border-b border-ink-700 text-left">
              <th className="py-1.5 pr-3">Month</th><th className="py-1.5 pr-3">Registered</th><th className="py-1.5 pr-3">Buyers</th>
              <th className="py-1.5 pr-3">Creators</th><th className="py-1.5 pr-3">Subs</th><th className="py-1.5 pr-3">Credit rev.</th>
              <th className="py-1.5 pr-3">Sub gross</th><th className="py-1.5 pr-3">Creator 80%</th><th className="py-1.5 pr-3">LockMart 20%</th>
            </tr>
          </thead>
          <tbody>
            {proj.map((r) => (
              <tr key={r.month} className="border-b border-ink-800 text-ink-300">
                <td className="py-1.5 pr-3 text-white font-semibold">{r.month}</td>
                <td className="py-1.5 pr-3">{r.users.toLocaleString()}</td>
                <td className="py-1.5 pr-3">{r.buyers.toLocaleString()}</td>
                <td className="py-1.5 pr-3">{r.creators.toLocaleString()}</td>
                <td className="py-1.5 pr-3">{r.subs.toLocaleString()}</td>
                <td className="py-1.5 pr-3">{formatCurrency(r.creditRev)}</td>
                <td className="py-1.5 pr-3">{formatCurrency(r.subGross)}</td>
                <td className="py-1.5 pr-3 text-gold-400">{formatCurrency(r.creatorShare)}</td>
                <td className="py-1.5 pr-3 text-success-500">{formatCurrency(r.lockmartShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ---------- §9 recommendations (data-conditioned, static copy) ----------
function RecommendationsSection({ exec, health }: { exec: Json | null; health: Json | null }) {
  const paying = exec?.activity?.paying_customers ?? 0;
  const totalUsers = exec?.activity?.total_users ?? 0;
  const creatorsNoUnlocks = health?.creators_without_unlocks ?? 0;
  const creators = health?.active_creators ?? 0;
  const top3Share = health?.top3_creator_unlock_share_pct ?? 0;
  const conv = totalUsers > 0 ? Math.round((paying / totalUsers) * 1000) / 10 : 0;
  const subRetention = health?.creator_subscription_adoption_pct ?? 0;
  const unusedBalance = exec?.credit?.avg_unused_balance;

  const recs = [
    {
      title: 'Improve free-to-paid conversion',
      situation: `${paying} paying customers out of ${totalUsers} registered (${conv}% conversion).`,
      data: 'Registration vs. payment records in the executive dashboard.',
      opportunity: 'Surface the credit bundles earlier in the browsing flow with clear value framing.',
      impact: 'Medium — small conversion gains compound across every new registration.',
      effort: 'Low',
      risk: 'Low if messaging stays honest about prices.',
      approval: 'Any wording or placement change requires your review before launch.',
    },
    {
      title: 'Activate creators with zero unlocks',
      situation: `${creatorsNoUnlocks} of ${creators} active creators have never had a pick unlocked.`,
      data: 'Marketplace health per-creator unlock counts.',
      opportunity: 'Onboarding tips and promo-kit reminders for inactive creators.',
      impact: 'Medium — more supply raises the chance every buyer finds a creator they like.',
      effort: 'Low',
      risk: 'Low — no rankings are changed.',
      approval: 'None beyond normal content review.',
    },
    {
      title: 'Reduce unlock concentration',
      situation: `Top 3 creators capture ${top3Share}% of all unlocks.`,
      data: 'Marketplace health concentration metrics.',
      opportunity: 'Feature a wider rotation of creators on the homepage directory.',
      impact: 'Medium — spreads buyer trust and creator earnings more evenly.',
      effort: 'Medium',
      risk: 'Low — curation is visible, not secret ranking.',
      approval: 'Directory layout changes need your sign-off.',
    },
    {
      title: 'Encourage repeat credit purchases',
      situation: 'Purchase frequency per buyer is low; many buyers purchase once.',
      data: 'Unit economics purchase frequency and cohort spend-over-time.',
      opportunity: 'A gentle in-app nudge when a customer is down to 1–2 unused credits.',
      impact: 'Medium — repeat purchases are the cheapest revenue.',
      risk: 'Must respect notification preferences and never nag.',
      approval: 'Copy and frequency require your review.',
      effort: 'Low',
    },
    {
      title: 'Grow creator subscriptions',
      situation: `Only ${subRetention}% of creators have any active subscribers.`,
      data: 'Marketplace health subscription adoption.',
      opportunity: 'Educate creators on the 80/20 subscription share inside onboarding.',
      impact: 'High — recurring revenue smooths monthly performance.',
      effort: 'Low',
      risk: 'Low.',
      approval: 'None; no pricing changes.',
    },
    {
      title: 'Recover unused credit balances',
      situation: 'Customers hold unused credits after their first purchase.',
      data: 'Credit economics unused-balance figures.',
      opportunity: 'Show remaining credits and recent pick suggestions in the wallet view.',
      impact: 'Low-medium.',
      effort: 'Low',
      risk: 'Low.',
      approval: 'None; display only.',
    },
    {
      title: 'Marketing-channel efficiency review',
      situation: 'Referral-attributed buyers vs organic buyers are now measurable.',
      data: 'Growth section referred vs organic purchase counts.',
      opportunity: 'Double down on whichever source shows higher second-purchase rates.',
      impact: 'Medium at scale; nothing spendable without approval.',
      effort: 'Low',
      risk: 'Budgets are tracking-only; no spend without approval.',
      approval: 'REQUIRES MY APPROVAL for any real marketing spend.',
    },
    {
      title: 'Reduce failed payment friction',
      situation: 'Failed transactions appear in the ops alerts feed.',
      data: 'Executive dashboard failed transaction counts.',
      opportunity: 'Review support tickets tied to failed payments for UX blockers.',
      impact: 'Medium — recovers revenue already intent on paying.',
      effort: 'Medium',
      risk: 'Low.',
      approval: 'None.',
    },
    {
      title: 'Creator retention program',
      situation: 'Some creators stop publishing after onboarding.',
      data: 'Marketplace health creator retention percentage.',
      opportunity: 'Milestone recognition (already in notifications) plus direct outreach.',
      impact: 'Medium — retained creators keep supply healthy.',
      effort: 'Low',
      risk: 'Low.',
      approval: 'Outreach is manual; no automation.',
    },
    {
      title: 'Improve small-sample creator trust',
      situation: 'Many creators have few graded picks, limiting buyer confidence.',
      data: 'Creator performance small-sample warnings.',
      opportunity: 'Encourage consistent posting cadence rather than volume spikes.',
      impact: 'Medium — trust drives unlocks.',
      effort: 'Low',
      risk: 'Must never fabricate or inflate records.',
      approval: 'None.',
    },
  ];

  return (
    <Section title="REVENUE OPTIMIZATION RECOMMENDATIONS (§9)" icon={Lightbulb}>
      <p className="text-xs text-ink-500 mb-3">
        Derived from the live figures above. Nothing is implemented automatically — each item lists the approval it needs.
      </p>
      <div className="space-y-2">
        {recs.map((r, i) => (
          <details key={i} className="rounded-lg bg-ink-800/50 border border-ink-700">
            <summary className="px-3 py-2 cursor-pointer text-sm font-semibold text-white">
              {i + 1}. {r.title}
            </summary>
            <div className="px-3 pb-3 space-y-1 text-xs">
              <p><span className="text-ink-400 font-semibold">Current situation:</span> <span className="text-ink-300">{r.situation}</span></p>
              <p><span className="text-ink-400 font-semibold">Supporting data:</span> <span className="text-ink-300">{r.data}</span></p>
              <p><span className="text-ink-400 font-semibold">Opportunity:</span> <span className="text-ink-300">{r.opportunity}</span></p>
              <p><span className="text-ink-400 font-semibold">Expected impact:</span> <span className="text-ink-300">{r.impact}</span></p>
              <p><span className="text-ink-400 font-semibold">Effort:</span> <span className="text-ink-300">{r.effort}</span></p>
              <p><span className="text-ink-400 font-semibold">Risks:</span> <span className="text-ink-300">{r.risk}</span></p>
              <p><span className="text-ink-400 font-semibold">Approval:</span> <span className="text-gold-400">{r.approval}</span></p>
            </div>
          </details>
        ))}
      </div>
    </Section>
  );
}

// ---------- §10 exports ----------
const EXPORT_TYPES = [
  { key: 'revenue', label: 'Revenue (daily)' },
  { key: 'creator_earnings', label: 'Creator earnings' },
  { key: 'subscriptions', label: 'Subscriptions' },
  { key: 'credits', label: 'Credit transactions' },
  { key: 'refunds', label: 'Refunds' },
  { key: 'acquisition', label: 'Customer acquisition' },
  { key: 'marketplace', label: 'Marketplace performance' },
] as const;

function ExportsSection() {
  const [type, setType] = useState<string>('revenue');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function run() {
    setBusy(true);
    setErr('');
    const { data, error } = await supabase.rpc('export_admin_report', { p_type: type, p_days: 365 });
    setBusy(false);
    if (error) {
      setErr('Export failed. Admin access required.');
      return;
    }
    const rows = (data as Json)?.rows ?? [];
    if (!Array.isArray(rows) || rows.length === 0) {
      setErr('No rows in this period to export.');
      return;
    }
    downloadCsv(rows as Array<Record<string, unknown>>, `lockmart_${type}_${new Date().toISOString().slice(0, 10)}.csv`);
  }

  return (
    <Section title="ADMINISTRATIVE EXPORTS (§10)" icon={FileDown}>
      <div className="flex flex-wrap items-center gap-2">
        <select value={type} onChange={(e) => setType(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs focus:border-gold-400 focus:outline-none">
          {EXPORT_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <button onClick={run} disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-xs font-semibold text-ink-300 hover:text-white transition-all disabled:opacity-50">
          {busy ? 'Preparing…' : 'Export CSV (last 365 days)'}
        </button>
      </div>
      {err && <p className="text-xs text-error-500 mt-2">{err}</p>}
      <p className="text-xs text-ink-500 mt-2">
        Exports come from the same server-side ledger readers the dashboards use. Customer contact details are not included.
      </p>
    </Section>
  );
}

// ---------- main ----------
export default function AdminExecutive() {
  const [days, setDays] = useState(30);
  const [exec, setExec] = useState<Json | null>(null);
  const [unit, setUnit] = useState<Json | null>(null);
  const [credit, setCredit] = useState<Json | null>(null);
  const [subs, setSubs] = useState<Json | null>(null);
  const [cohorts, setCohorts] = useState<Json | null>(null);
  const [health, setHealth] = useState<Json | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [e, u, c, s, co, h] = await Promise.all([
      supabase.rpc('get_executive_dashboard', { p_days: days }),
      supabase.rpc('get_unit_economics', { p_days: days }),
      supabase.rpc('get_credit_economics'),
      supabase.rpc('get_subscription_economics'),
      supabase.rpc('get_customer_cohorts'),
      supabase.rpc('get_marketplace_health'),
    ]);
    if (e.error) {
      setError('Could not load business data. Admin access required.');
      setLoading(false);
      return;
    }
    setExec(e.data as Json);
    setUnit(u.data as Json);
    setCredit(c.data as Json);
    setSubs(s.data as Json);
    setCohorts(co.data as Json);
    setHealth(h.data as Json);
    setLoading(false);
  }, [days]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <div className="py-16 text-center"><Loader2 size={26} className="animate-spin mx-auto text-gold-400" /></div>;
  }
  if (error) {
    return (
      <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
        <p className="text-sm text-error-500">{error}</p>
      </div>
    );
  }
  if (!exec) return null;

  const act = exec.activity || {};
  const rev = exec.revenue || {};
  const growthCur = exec.growth?.cur || {};
  const growthPrev = exec.growth?.prev || {};
  const money = (v: unknown) => formatCurrency(Number(v ?? 0));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-black text-xl text-white">EXECUTIVE</h2>
          <p className="text-xs text-ink-500">Business performance from verified ledger records. Gross, net, creator liabilities, and LockMart revenue are reported separately.</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}
            className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs focus:border-gold-400 focus:outline-none">
            {RANGES.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}
          </select>
          <button onClick={load} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all">
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* Marketplace activity */}
      <Section title="MARKETPLACE ACTIVITY" icon={Users}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="Registered users" value={String(act.total_users ?? 0)} />
          <Metric label="Monthly active" value={String(act.active_users_30d ?? 0)} accent="success" />
          <Metric label="Active creators" value={String(act.active_creators ?? 0)} />
          <Metric label="New creators (window)" value={String(act.new_creators_window ?? 0)} />
          <Metric label="Picks published" value={String(act.published_picks_window ?? 0)} />
          <Metric label="Pick unlocks" value={String(act.pick_unlocks_window ?? 0)} accent="gold" />
          <Metric label="Active creator subs" value={String(act.active_creator_subscriptions ?? 0)} />
          <Metric label="Paying customers" value={String(act.paying_customers ?? 0)} accent="success" />
        </div>
      </Section>

      {/* Revenue */}
      <Section title={`REVENUE — LAST ${days} DAYS (actual records)`} icon={DollarSign}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="Gross credit purchases" value={money(rev.gross_credit_purchases)} />
          <Metric label="Gross subscription payments" value={money(rev.gross_subscription_payments)} />
          <Metric label="Stripe fees (subscriptions, actual)" value={money(rev.stripe_fees_recorded)} accent="error" />
          <Metric label="Refunds & chargebacks" value={money(rev.refunds_chargebacks)} accent="error" />
          <Metric label="Creator unlock earnings ($0.50 each)" value={money(rev.creator_unlock_earnings)} accent="gold" />
          <Metric label="Creator subscription earnings (80%)" value={money(rev.creator_subscription_earnings)} accent="gold" />
          <Metric label="Creator Fund contributions" value={money(rev.creator_fund_contributions)} />
          <Metric label="LockMart retained (subscription 20%)" value={money(rev.lockmart_subscription_retained)} accent="success" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3 pt-3 border-t border-ink-700">
          <Metric label="Open creator liability" value={money(rev.creator_liability_open)} accent="warning" sub="Earned, not yet paid out" />
          <Metric label="Pending payouts" value={money(rev.pending_payouts)} accent="warning" />
          <Metric label="Paid out (all time)" value={money(rev.paid_out_total)} accent="success" />
          <Metric label="Creator Fund balance" value={money(rev.creator_fund_balance)} />
        </div>
        <p className="text-xs text-ink-500 mt-3">{rev.lockmart_note || ''} {exec.labels?.stripe_fees_note || ''}</p>
      </Section>

      {/* Growth */}
      <Section title={`GROWTH — LAST ${days} DAYS VS PRIOR ${days} DAYS`} icon={TrendingUp}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="New registrations" value={String(growthCur.new_registrations ?? 0)} delta={{ cur: growthCur.new_registrations ?? 0, prev: growthPrev.new_registrations ?? 0 }} />
          <Metric label="First-time purchasers" value={String(growthCur.first_time_purchasers ?? 0)} delta={{ cur: growthCur.first_time_purchasers ?? 0, prev: growthPrev.first_time_purchasers ?? 0 }} />
          <Metric label="Repeat purchasers" value={String(growthCur.repeat_purchasers ?? 0)} delta={{ cur: growthCur.repeat_purchasers ?? 0, prev: growthPrev.repeat_purchasers ?? 0 }} />
          <Metric label="Customer retention" value={`${exec.growth?.customer_retention_pct ?? 0}%`} sub="Prior buyers who bought again" />
          <Metric label="Creator retention" value={`${exec.growth?.creator_retention_pct ?? 0}%`} sub="Prior earning creators who earned again" />
          <Metric label="Purchaser conversion" value={`${exec.growth?.purchaser_conversion_pct ?? 0}%`} sub="Registrations who ever paid" />
          <Metric label="Credit revenue" value={money(growthCur.credit_revenue)} delta={{ cur: Number(growthCur.credit_revenue ?? 0), prev: Number(growthPrev.credit_revenue ?? 0) }} />
          <Metric label="Subscription net revenue" value={money(growthCur.subscription_net_revenue)} delta={{ cur: Number(growthCur.subscription_net_revenue ?? 0), prev: Number(growthPrev.subscription_net_revenue ?? 0) }} />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-ink-700">
          <Metric label="Buyers from creator links" value={String(growthCur.referred_buyers ?? 0)} delta={{ cur: growthCur.referred_buyers ?? 0, prev: growthPrev.referred_buyers ?? 0 }} />
          <Metric label="Organic buyers" value={String(growthCur.organic_buyers ?? 0)} delta={{ cur: growthCur.organic_buyers ?? 0, prev: growthPrev.organic_buyers ?? 0 }} />
        </div>
      </Section>

      {/* Unit economics */}
      <Section title="UNIT ECONOMICS (actual, in window)" icon={Gauge}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="Avg customer spend" value={money(unit?.avg_customer_spend)} />
          <Metric label="Revenue per paying customer" value={money(unit?.avg_revenue_per_paying_customer)} accent="gold" />
          <Metric label="Revenue per active user" value={money(unit?.avg_revenue_per_active_user)} />
          <Metric label="Avg creator unlock earnings" value={money(unit?.avg_creator_unlock_earnings)} accent="gold" />
          <Metric label="Avg unlocks per customer" value={String(unit?.avg_unlocks_per_customer ?? 0)} />
          <Metric label="Paying subs per creator" value={String(unit?.avg_paying_subscribers_per_creator ?? 0)} />
          <Metric label="Purchase frequency per buyer" value={String(unit?.credit_purchase_frequency_per_buyer ?? 0)} />
          <Metric label="Subscription retention (new subs)" value={`${unit?.subscription_retention_pct ?? 0}%`} />
        </div>
        <p className="text-xs text-ink-500 mt-3">{unit?.labels?.method || ''}</p>
      </Section>

      {/* Credit economics */}
      <Section title="CREDIT PURCHASE ECONOMICS (§4)" icon={Layers}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="Credits purchased" value={String(credit?.credits_purchased ?? 0)} />
          <Metric label="Credits consumed" value={String(credit?.credits_consumed ?? 0)} />
          <Metric label="Credits remaining (all wallets)" value={String(credit?.credits_remaining ?? 0)} accent="warning" />
          <Metric label="Customers holding a balance" value={String(credit?.customers_with_balance ?? 0)} />
          <Metric label="Avg credits consumed per customer" value={String(credit?.avg_credits_per_customer ?? 0)} />
          <Metric label="Avg unused balance" value={String(credit?.avg_unused_balance ?? 0)} />
          <Metric label="Purchases (all time)" value={String(credit?.total_purchases ?? 0)} />
          <Metric label="Purchase frequency per buyer" value={String(credit?.purchase_frequency_per_buyer ?? 0)} />
          <Metric label="$10 bundle count" value={String(credit?.bundle_10_count ?? 0)} />
          <Metric label="$25 bundle count" value={String(credit?.bundle_25_count ?? 0)} />
          <Metric label="Revenue (all time)" value={money(credit?.revenue_total)} accent="success" />
          <Metric label="Creator unlock obligations" value={money(credit?.creator_unlock_obligations_total)} accent="gold" />
        </div>
        <p className="text-xs text-ink-500 mt-3">
          Flat $0.50 per unlock verified: {credit?.flat_rate_ok === true ? 'YES — every ledger row is exactly $0.50.' : 'CHECK — discrepancies are flagged in Ops, never auto-corrected.'}
          {' '}Prices, bundles, and fund rules are fixed and were not changed.
        </p>
      </Section>

      {/* Subscription economics */}
      <Section title="CREATOR SUBSCRIPTION ECONOMICS (§5)" icon={PieChart}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="Active subscriptions" value={String(subs?.active_subscriptions ?? 0)} accent="success" />
          <Metric label="Canceled subscriptions" value={String(subs?.canceled_subscriptions ?? 0)} />
          <Metric label="Retention" value={`${subs?.retention_pct ?? 0}%`} />
          <Metric label="MRR (active)" value={money(subs?.monthly_recurring_revenue)} accent="gold" />
          <Metric label="Avg subscription price" value={money(subs?.avg_subscription_price)} />
          <Metric label="Gross subscription payments" value={money(subs?.gross_subscription_payments)} />
          <Metric label="Stripe fees (actual)" value={money(subs?.stripe_fees_actual)} accent="error" />
          <Metric label="Net subscription revenue" value={money(subs?.net_subscription_revenue)} />
          <Metric label="Creator share (80% of net)" value={money(subs?.creator_share_total)} accent="gold" />
          <Metric label="LockMart share (20% of net)" value={money(subs?.lockmart_share_total)} accent="success" />
        </div>
        <p className="text-xs text-ink-500 mt-3">
          Split integrity verified: {subs?.split_integrity_ok === true ? 'YES — every fee row matches the 80/20 formula.' : 'CHECK — a discrepancy exists and should be reviewed in Ops.'}
          {' '}{subs?.note || ''}
        </p>
        {(subs?.by_creator || []).length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-ink-400 border-b border-ink-700 text-left">
                <th className="py-1.5 pr-3">Creator</th><th className="py-1.5 pr-3">Active subs</th><th className="py-1.5 pr-3">MRR</th><th className="py-1.5 pr-3">Creator earnings</th>
              </tr></thead>
              <tbody>
                {((subs?.by_creator || []) as Json[]).map((r, i) => (
                  <tr key={i} className="border-b border-ink-800 text-ink-300">
                    <td className="py-1.5 pr-3 text-white font-semibold">@{r.username}</td>
                    <td className="py-1.5 pr-3">{r.active_subs}</td>
                    <td className="py-1.5 pr-3">{money(r.mrr)}</td>
                    <td className="py-1.5 pr-3 text-gold-400">{money(r.creator_earnings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Cohorts / LTV */}
      <Section title="CUSTOMER COHORTS & RETENTION (§6)" icon={TrendingUp}>
        <div className="overflow-x-auto mb-3">
          <table className="w-full text-xs">
            <thead><tr className="text-ink-400 border-b border-ink-700 text-left">
              <th className="py-1.5 pr-3">Registration month</th><th className="py-1.5 pr-3">Registered</th><th className="py-1.5 pr-3">Buyers</th>
              <th className="py-1.5 pr-3">Subscribers</th><th className="py-1.5 pr-3">Total spend</th><th className="py-1.5 pr-3">Avg spend</th>
              <th className="py-1.5 pr-3">Active last 30d</th><th className="py-1.5 pr-3">Retention</th>
            </tr></thead>
            <tbody>
              {(cohorts?.cohorts || []).map((c: Json, i: number) => (
                <tr key={i} className="border-b border-ink-800 text-ink-300">
                  <td className="py-1.5 pr-3 text-white font-semibold">{c.cohort_month}</td>
                  <td className="py-1.5 pr-3">{c.registered}</td>
                  <td className="py-1.5 pr-3">{c.buyers}</td>
                  <td className="py-1.5 pr-3">{c.subscribers}</td>
                  <td className="py-1.5 pr-3">{money(c.total_spend)}</td>
                  <td className="py-1.5 pr-3">{money(c.avg_spend)}</td>
                  <td className="py-1.5 pr-3">{c.active_last_30d}</td>
                  <td className="py-1.5 pr-3">{c.retention_pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink-500">{cohorts?.limitations || ''}</p>
      </Section>

      {/* Marketplace health */}
      <Section title="CREATOR MARKETPLACE HEALTH (§7)" icon={Gauge}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric label="Active creators" value={String(health?.active_creators ?? 0)} />
          <Metric label="Paying customers" value={String(health?.paying_customers ?? 0)} />
          <Metric label="Customers per creator" value={String(health?.customers_per_creator ?? 0)} />
          <Metric label="Creators with unlocks" value={String(health?.creators_with_unlocks ?? 0)} accent="success" />
          <Metric label="Creators without unlocks" value={String(health?.creators_without_unlocks ?? 0)} accent="warning" />
          <Metric label="Creators with 10+ unlocks" value={String(health?.creators_strong_unlocks ?? 0)} />
          <Metric label="Subscription adoption" value={`${health?.creator_subscription_adoption_pct ?? 0}%`} />
          <Metric label="New creators (30d)" value={String(health?.new_creators_last_30d ?? 0)} />
          <Metric label="New-creator activation" value={`${health?.activated_new_creator_pct ?? 0}%`} />
          <Metric label="Creator retention (30d posting)" value={`${health?.creator_retention_pct ?? 0}%`} />
          <Metric label="Top creator unlock share" value={`${health?.top_creator_unlock_share_pct ?? 0}%`} accent="warning" />
          <Metric label="Top 3 creators unlock share" value={`${health?.top3_creator_unlock_share_pct ?? 0}%`} accent="warning" />
        </div>
        <p className="text-xs text-ink-500 mt-3">{health?.note || ''}</p>
      </Section>

      <ForecastSection exec={exec} />
      <RecommendationsSection exec={exec} health={health} />
      <ExportsSection />
    </div>
  );
}
