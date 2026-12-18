import { useEffect, useState } from 'react';
import { Users, TrendingUp, DollarSign, Share2, Flag, BarChart3, Wallet, Loader2, AlertCircle, Trophy, RotateCcw, Check, ShieldCheck, History, Landmark, XCircle, Ban, ShieldAlert, MapPin, Target, Activity, LifeBuoy, Gauge, Megaphone, Brain, LineChart } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Profile, Pick, CreatorFund, PickCopyFlag, StateEligibility, StateAuditLog, UserMembership, Game, PlayerStat, RefundReviewCase } from '@/types';
import { formatCurrency, formatCurrencyShort, formatRecord, calculateRecord, buildLeaderboard } from '@/lib/utils';
import { US_STATES } from '@/lib/eligibility';
import ComplianceView, { type ComplianceOverview } from '@/components/ComplianceView';
import AdminSystemHealth from '@/components/AdminSystemHealth';
import AdminSupportQueue from '@/components/AdminSupportQueue';
import AdminOpsDashboard from '@/components/AdminOpsDashboard';
import AdminMarketingHub from '@/components/AdminMarketingHub';
import AdminIntelligence from '@/components/admin/AdminIntelligence';
import AdminExecutive from '@/components/admin/AdminExecutive';
import type { GrowthMetrics } from '@/types';

type AdminTab = 'overview' | 'executive' | 'intelligence' | 'system' | 'ops' | 'support' | 'marketing' | 'growth' | 'users' | 'picks' | 'grading' | 'creator-fund' | 'financials' | 'payouts' | 'refunds' | 'sharing' | 'compliance' | 'copy-flags' | 'player-stats';

interface GradingHistoryRow {
  old_result: string | null;
  new_result: string | null;
  source: string | null;
  reason: string | null;
  created_at: string;
}

interface PayoutRequestRow {
  id: string;
  creator_id: string;
  amount: number;
  status: string;
  rejection_reason: string | null;
  stripe_payout_reference: string | null;
  requested_at: string;
  completed_at: string | null;
}

interface PayoutEventRow {
  id: string;
  request_id: string;
  action: string;
  reason: string | null;
  created_at: string;
  actor_username: string | null;
}

interface GradingRunRow {
  run_id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  trigger_source: string;
  graded_count: number;
  pending_count: number;
  error_message: string | null;
}

export default function AdminPage() {
  const { profile } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [creatorFund, setCreatorFund] = useState<CreatorFund | null>(null);
  const [copyFlags, setCopyFlags] = useState<PickCopyFlag[]>([]);
  const [states, setStates] = useState<StateEligibility[]>([]);
  const [auditLogs, setAuditLogs] = useState<StateAuditLog[]>([]);
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [financialReport, setFinancialReport] = useState<Record<string, number> | null>(null);
  const [payoutPreview, setPayoutPreview] = useState<Array<{ user_id: string; username: string; unlocks: number; share: number; perPick: Array<{ pick_id: string; unlocks: number; earnings: number }> }>>([]);
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [payoutResult, setPayoutResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Player stats state
  const [statsGames, setStatsGames] = useState<Game[]>([]);
  const [selectedStatsGame, setSelectedStatsGame] = useState<string>('');
  const [pendingPropPicks, setPendingPropPicks] = useState<Pick[]>([]);
  const [playerStats, setPlayerStats] = useState<PlayerStat[]>([]);
  const [statEntries, setStatEntries] = useState<Record<string, { value: string; didScore: boolean }>>({});
  const [savingStats, setSavingStats] = useState(false);
  const [statsSaved, setStatsSaved] = useState(false);

  // Payout management state (Phase 4)
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequestRow[]>([]);
  const [payoutEvents, setPayoutEvents] = useState<PayoutEventRow[]>([]);
  const [payoutsLoaded, setPayoutsLoaded] = useState(false);
  const [payoutsLoading, setPayoutsLoading] = useState(false);
  const [payoutFilter, setPayoutFilter] = useState<'all' | 'pending' | 'approved' | 'processing' | 'paid' | 'rejected' | 'failed'>('all');
  const [payoutCreatorFilter, setPayoutCreatorFilter] = useState('');
  const [payoutDateFrom, setPayoutDateFrom] = useState('');
  const [payoutDateTo, setPayoutDateTo] = useState('');
  const [payoutMinAmount, setPayoutMinAmount] = useState('');
  const [payoutBusyId, setPayoutBusyId] = useState<string | null>(null);
  const [payoutRejectId, setPayoutRejectId] = useState<string | null>(null);
  const [payoutRejectReason, setPayoutRejectReason] = useState('');
  const [payoutRefId, setPayoutRefId] = useState<string | null>(null);
  const [payoutRefInput, setPayoutRefInput] = useState('');
  const [payoutError, setPayoutError] = useState('');
  const [payoutMessage, setPayoutMessage] = useState<string | null>(null);

  // Refund review state
  const [refundCases, setRefundCases] = useState<RefundReviewCase[]>([]);
  const [refundsLoading, setRefundsLoading] = useState(false);
  const [refundsLoaded, setRefundsLoaded] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Compliance dashboard state (Phase 5)
  const [compliance, setCompliance] = useState<ComplianceOverview | null>(null);
  const [complianceLoading, setComplianceLoading] = useState(false);
  const [complianceBusy, setComplianceBusy] = useState(false);
  const [complianceMsg, setComplianceMsg] = useState<string | null>(null);
  const [complianceError, setComplianceError] = useState('');

  // Grading & integrity state
  const [gradingGames, setGradingGames] = useState<Game[]>([]);
  const [selectedGradingGame, setSelectedGradingGame] = useState<string>('');
  const [gradingGamePicks, setGradingGamePicks] = useState<Pick[]>([]);
  const [gradingResults, setGradingResults] = useState<Record<string, string>>({});
  const [gradingReasons, setGradingReasons] = useState<Record<string, string>>({});
  const [gradingBusyId, setGradingBusyId] = useState<string | null>(null);
  const [gradingMessage, setGradingMessage] = useState<string | null>(null);
  const [gradingError, setGradingError] = useState('');
  const [historyPick, setHistoryPick] = useState<Pick | null>(null);
  const [historyRows, setHistoryRows] = useState<GradingHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Scheduler health state (Phase 3.1)
  const [gradingRuns, setGradingRuns] = useState<GradingRunRow[]>([]);
  const [awaitingGames, setAwaitingGames] = useState<Array<{ game: Game; pending: number }>>([]);

  // Growth dashboard state (Phase 7)
  const [growth, setGrowth] = useState<GrowthMetrics | null>(null);
  const [growthError, setGrowthError] = useState('');

  useEffect(() => {
    async function loadData() {
      const [profilesRes, picksRes, fundRes, flagsRes, statesRes, auditRes, memRes] = await Promise.all([
        supabase.from('profiles').select('*'),
        supabase.from('picks').select('*'),
        supabase.from('creator_fund').select('*').maybeSingle(),
        supabase.from('pick_copy_flags').select('*'),
        supabase.from('state_eligibility').select('*').order('state_name'),
        supabase.from('state_audit_log').select('*').order('created_at', { ascending: false }).limit(20),
        supabase.from('user_memberships').select('*'),
      ]);

      setProfiles((profilesRes.data as Profile[]) || []);
      setPicks((picksRes.data as Pick[]) || []);
      setCreatorFund(fundRes.data as CreatorFund);
      setCopyFlags((flagsRes.data as PickCopyFlag[]) || []);
      setStates((statesRes.data as StateEligibility[]) || []);
      setAuditLogs((auditRes.data as StateAuditLog[]) || []);
      setMemberships((memRes.data as UserMembership[]) || []);

      supabase.rpc('get_admin_financial_report').then(({ data }) => {
        if (data) setFinancialReport(data as Record<string, number>);
      });

      // Load completed games for player stats tab + grading tab
      const { data: completedGames } = await supabase
        .from('games')
        .select('*')
        .order('commence_time', { ascending: false })
        .limit(100);
      setStatsGames((completedGames as Game[]) || []);
      setGradingGames((completedGames as Game[]) || []);

      // Scheduler runs + completed games still holding pending picks
      const runsRes = await supabase
        .from('grading_runs')
        .select('*')
        .order('started_at', { ascending: false })
        .limit(10);
      setGradingRuns((runsRes.data as GradingRunRow[]) || []);

      const { data: pendingByGame } = await supabase
        .from('picks')
        .select('game_id')
        .eq('result', 'pending');
      const pendingCounts = new Map<string, number>();
      for (const row of (pendingByGame as Array<{ game_id: string }>) || []) {
        if (row.game_id) pendingCounts.set(row.game_id, (pendingCounts.get(row.game_id) || 0) + 1);
      }
      const awaiting: Array<{ game: Game; pending: number }> = [];
      for (const g of (completedGames as Game[]) || []) {
        const n = pendingCounts.get(g.id) || 0;
        if (n > 0) awaiting.push({ game: g, pending: n });
      }
      setAwaitingGames(awaiting);

      setLoading(false);
    }
    loadData();
  }, []);

  if (loading) {
    return (
      <div className="p-6 lg:p-8 max-w-6xl mx-auto">
        <div className="h-8 w-48 rounded bg-ink-800 animate-pulse mb-6" />
        <div className="h-64 rounded-2xl bg-ink-800 animate-pulse" />
      </div>
    );
  }

  function loadPayouts() {
    if (payoutsLoading) return;
    setPayoutsLoading(true);
    Promise.all([
      supabase.from('payout_requests').select('*').order('requested_at', { ascending: false }),
      supabase.from('payout_request_events').select('id, request_id, action, reason, created_at, actor_id').order('created_at', { ascending: false }),
    ])
      .then(([reqRes, evRes]) => {
        setPayoutRequests((reqRes.data as PayoutRequestRow[]) || []);
        const usernameById = new Map(profiles.map((p) => [p.user_id, p.username]));
        setPayoutEvents(
          ((evRes.data as unknown as Array<{ id: string; request_id: string; action: string; reason: string | null; created_at: string; actor_id: string | null }> | null) || []).map((e) => ({
            id: e.id,
            request_id: e.request_id,
            action: e.action,
            reason: e.reason,
            created_at: e.created_at,
            actor_username: e.actor_id ? usernameById.get(e.actor_id) ?? null : null,
          }))
        );
        setPayoutsLoaded(true);
      })
      .finally(() => setPayoutsLoading(false));
  }

  async function payoutAction(requestId: string, action: 'approve' | 'reject' | 'processing' | 'paid' | 'failed', extra?: { reason?: string; reference?: string }) {
    setPayoutBusyId(requestId);
    setPayoutError('');
    setPayoutMessage(null);
    let error: { message: string } | null = null;
    if (action === 'paid') {
      ({ error } = await supabase.rpc('admin_complete_payout', {
        p_request_id: requestId,
        p_stripe_reference: extra?.reference || null,
        p_success: true,
        p_note: extra?.reason || null,
      }));
    } else if (action === 'failed') {
      ({ error } = await supabase.rpc('admin_complete_payout', {
        p_request_id: requestId,
        p_success: false,
        p_note: extra?.reason || null,
      }));
    } else {
      ({ error } = await supabase.rpc('admin_review_payout', {
        p_request_id: requestId,
        p_action: action,
        p_reason: extra?.reason || null,
      }));
    }
    setPayoutBusyId(null);
    if (error) {
      if (error.message.includes('REASON_REQUIRED')) setPayoutError('A reason of at least 3 characters is required to reject a request.');
      else if (error.message.includes('ALREADY_SETTLED')) setPayoutError('This request was already settled.');
      else if (error.message.includes('DUPLICATE_REFERENCE')) setPayoutError('That Stripe reference is already used by another payout.');
      else if (error.message.includes('NOT_AUTHORIZED')) setPayoutError('Admin access required.');
      else setPayoutError('The action failed. Please refresh and try again.');
      return;
    }
    setPayoutMessage(`Request ${action === 'paid' ? 'marked paid' : action === 'failed' ? 'marked failed (funds released)' : action === 'approve' ? 'approved' : action === 'reject' ? 'rejected (funds released)' : 'marked processing'}.`);
    setPayoutRejectId(null);
    setPayoutRejectReason('');
    setPayoutRefId(null);
    setPayoutRefInput('');
    loadPayouts();
  }

  async function handleCopyFlagAction(flagId: string, action: 'confirm_legitimate' | 'confirm_copied' | 'warn_user' | 'suspend_user') {
    const notes = window.prompt(
      action === 'suspend_user'
        ? 'Suspending restricts the flagged user and preserves all their data. Enter a reason (required):'
        : 'Enter a note for this review action (required):',
      ''
    );
    if (!notes || notes.trim().length < 3) {
      setPayoutError('A note of at least 3 characters is required.');
      return;
    }
    const { error } = await supabase.rpc('admin_review_copy_flag', {
      p_flag_id: flagId,
      p_action: action,
      p_notes: notes.trim(),
    });
    if (error) {
      if (error.message.includes('NOT_AUTHORIZED')) setPayoutError('Admin access required.');
      else if (error.message.includes('REASON_REQUIRED')) setPayoutError('A note of at least 3 characters is required.');
      else setPayoutError('The action failed. Please refresh and try again.');
      return;
    }
    setPayoutError('');
    const { data } = await supabase.from('pick_copy_flags').select('*');
    setCopyFlags((data as PickCopyFlag[]) || []);
  }

  async function loadCompliance() {
    if (complianceLoading) return;
    setComplianceLoading(true);
    const res = await supabase.rpc('get_admin_compliance_overview');
    if (res.error) {
      setComplianceError('Could not load compliance data. Please refresh.');
    } else if (res.data) {
      setCompliance(res.data as unknown as ComplianceOverview);
      setComplianceError('');
    }
    setComplianceLoading(false);
  }

  async function runComplianceAction(fn: () => PromiseLike<{ error: { message: string } | null }>, successMsg: string) {
    setComplianceBusy(true);
    setComplianceError('');
    setComplianceMsg(null);
    const { error } = await fn();
    setComplianceBusy(false);
    if (error) {
      if (error.message.includes('REASON_REQUIRED')) setComplianceError('A reason of at least 3 characters is required.');
      else if (error.message.includes('NOT_AUTHORIZED')) setComplianceError('Admin access required.');
      else if (error.message.includes('STATE_NOT_FOUND')) setComplianceError('Unknown state.');
      else if (error.message.includes('USER_NOT_FOUND')) setComplianceError('User not found.');
      else setComplianceError('The action failed. Please refresh and try again.');
      return;
    }
    setComplianceMsg(successMsg);
    loadCompliance();
  }

  if (!profile?.is_admin) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto text-center py-20">
        <p className="text-ink-400 text-lg">Access denied. Administrator accounts only.</p>
      </div>
    );
  }

  const tabs: { key: AdminTab; label: string; icon: typeof Users }[] = [
    { key: 'overview', label: 'Overview', icon: BarChart3 },
    { key: 'executive', label: 'Executive', icon: LineChart },
    { key: 'intelligence', label: 'Intelligence', icon: Brain },
    { key: 'system', label: 'System', icon: Activity },
    { key: 'support', label: 'Support', icon: LifeBuoy },
    { key: 'ops', label: 'Ops', icon: Gauge },
    { key: 'marketing', label: 'Marketing', icon: Megaphone },
    { key: 'growth', label: 'Growth', icon: Target },
    { key: 'users', label: 'Users', icon: Users },
    { key: 'picks', label: 'Picks', icon: TrendingUp },
    { key: 'grading', label: 'Grading', icon: ShieldCheck },
    { key: 'creator-fund', label: 'Creator Fund', icon: DollarSign },
    { key: 'financials', label: 'Financials', icon: Wallet },
    { key: 'payouts', label: 'Payouts', icon: Landmark },
    { key: 'refunds', label: 'Refund Review', icon: RotateCcw },
    { key: 'sharing', label: 'Sharing', icon: Share2 },
    { key: 'compliance', label: 'Compliance', icon: ShieldAlert },
    { key: 'copy-flags', label: 'Copy Flags', icon: Flag },
    { key: 'player-stats', label: 'Player Stats', icon: Trophy },
  ];

  const totalUsers = profiles.length;
  const verifiedUsers = profiles.filter((p) => p.is_verified).length;
  const totalPicks = picks.length;
  const wins = picks.filter((p) => p.result === 'WIN').length;
  const losses = picks.filter((p) => p.result === 'LOSS').length;
  const pushes = picks.filter((p) => p.result === 'PUSH').length;
  const lockedPicks = picks.filter((p) => p.locked).length;
  const flaggedPicks = picks.filter((p) => p.copy_status === 'FLAGGED').length;
  const watchPicks = picks.filter((p) => p.copy_status === 'WATCH').length;
  const sportBreakdown = picks.reduce((acc, p) => {
    acc[p.sport_name] = (acc[p.sport_name] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display font-black text-4xl text-white mb-2">ADMIN DASHBOARD</h1>
        <p className="text-ink-300">Platform management and analytics.</p>
      </div>

      {/* Tab navigation */}
      <div className="flex gap-2 mb-6 overflow-x-auto scrollbar-thin pb-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-semibold text-sm whitespace-nowrap transition-all ${
              tab === t.key ? 'bg-gradient-gold text-ink-950' : 'bg-ink-800 text-ink-300 hover:text-white'
            }`}
          >
            <t.icon size={16} />
            {t.label}
          </button>
        ))}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatBox label="Total Users" value={String(totalUsers)} />
            <StatBox label="Verified Users" value={String(verifiedUsers)} />
            <StatBox label="Total Picks" value={String(totalPicks)} />
            <StatBox label="Locked Picks" value={String(lockedPicks)} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-3">PICK RESULTS</h3>
              <div className="flex gap-4">
                <div><span className="text-success-500 font-bold text-xl">{wins}</span> <span className="text-ink-400 text-sm">Wins</span></div>
                <div><span className="text-error-500 font-bold text-xl">{losses}</span> <span className="text-ink-400 text-sm">Losses</span></div>
                <div><span className="text-warning-500 font-bold text-xl">{pushes}</span> <span className="text-ink-400 text-sm">Pushes</span></div>
              </div>
            </div>
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-3">CREATOR FUND</h3>
              <div className="text-3xl font-display font-black text-gradient-gold">
                {creatorFund ? formatCurrencyShort(creatorFund.total_balance) : '—'}
              </div>
              <div className="text-sm text-success-500 mt-1">+ {creatorFund ? formatCurrencyShort(creatorFund.monthly_addition) : ''} this month</div>
            </div>
          </div>
        </div>
      )}

      {/* EXECUTIVE (Phase 14) */}
      {tab === 'executive' && <AdminExecutive />}

      {/* INTELLIGENCE (Phase 13) */}
      {tab === 'intelligence' && <AdminIntelligence />}

      {/* SYSTEM (Phase 8) */}
      {tab === 'system' && <AdminSystemHealth />}

      {/* SUPPORT (Phase 9) */}
      {tab === 'support' && <AdminSupportQueue />}

      {/* OPS (Phase 10) */}
      {tab === 'ops' && <AdminOpsDashboard />}

      {/* MARKETING (Phase 12) */}
      {tab === 'marketing' && <AdminMarketingHub />}

      {/* GROWTH (Phase 7) */}
      {tab === 'growth' && (() => {
        if (!growth && !growthError) {
          supabase.rpc('get_admin_growth_metrics').then(({ data, error }) => {
            if (error) setGrowthError('Could not load growth metrics. Admin access required.');
            else if (data) setGrowth(data as unknown as GrowthMetrics);
          });
        }
        const fmt = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString('en-US'));
        const money = (n: number | undefined) => (n === undefined ? '—' : formatCurrency(Number(n)));
        return (
          <div className="space-y-4">
            {growthError && (
              <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
                <p className="text-sm text-error-500">{growthError}</p>
              </div>
            )}
            {!growth && !growthError && (
              <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>
            )}
            {growth && (
              <>
                <div className="p-4 rounded-xl bg-ink-900/60 border border-ink-700">
                  <p className="text-xs text-ink-500">All figures come from live database records (profiles, purchases, subscription fees, share-link events). Test and live transactions are not separated — Stripe test-mode purchases are identified by their test payment IDs in the Payments tab.</p>
                </div>
                <div>
                  <h3 className="font-display font-bold text-white mb-3">USERS</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <StatBox label="Total Registered" value={fmt(growth.users.total_users)} />
                    <StatBox label="New Today" value={fmt(growth.users.new_today)} accent="success" />
                    <StatBox label="New This Week" value={fmt(growth.users.new_week)} />
                    <StatBox label="New This Month" value={fmt(growth.users.new_month)} />
                  </div>
                </div>
                <div>
                  <h3 className="font-display font-bold text-white mb-3">CREATORS</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <StatBox label="Total Creators" value={fmt(growth.creators.total_creators)} />
                    <StatBox label="New This Week" value={fmt(growth.creators.new_creators_week)} accent="success" />
                    <StatBox label="New This Month" value={fmt(growth.creators.new_creators_month)} />
                    <StatBox label="Activation Rate" value={`${growth.activation_rate}%`} accent="warning" />
                  </div>
                </div>
                <div>
                  <h3 className="font-display font-bold text-white mb-3">CONVERSIONS</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <StatBox label="Bundle Purchases" value={fmt(growth.purchases.total_purchases)} />
                    <StatBox label="Paying Users" value={fmt(growth.purchases.paying_users)} />
                    <StatBox label="Active Subscriptions" value={fmt(growth.subscriptions.total_subscriptions)} />
                    <StatBox label="Registered → Paid" value={`${growth.reg_to_purchase_rate}%`} accent="success" />
                  </div>
                </div>
                <div>
                  <h3 className="font-display font-bold text-white mb-3">REVENUE BY SOURCE</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <StatBox label="Bundle Revenue (total)" value={money(growth.purchases.revenue_bundles_total)} />
                    <StatBox label="Bundle Revenue (30d)" value={money(growth.purchases.revenue_bundles_30d)} accent="success" />
                    <StatBox label="LockMart Share (subs)" value={money(growth.fees.platform_share_total)} accent="warning" />
                    <StatBox label="Creator Share (subs)" value={money(growth.fees.creator_share_total)} />
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-3">
                    <StatBox label="Stripe Fees (subs)" value={money(growth.fees.stripe_fees_total)} accent="error" />
                    <StatBox label="Creator Fund Paid Out" value={money(growth.fund.fund_earned_total)} />
                    <StatBox label="Creator Sub Revenue" value={money(growth.subscriptions.creator_revenue_subs)} />
                  </div>
                </div>
                <div>
                  <h3 className="font-display font-bold text-white mb-3">SHARE LINKS</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <StatBox label="Link Clicks" value={fmt(growth.links.link_clicks)} />
                    <StatBox label="Registrations from Links" value={fmt(growth.links.link_signups)} accent="success" />
                    <StatBox label="First Purchases from Links" value={fmt(growth.links.link_purchases)} />
                    <StatBox label="Subscriptions from Links" value={fmt(growth.links.link_subscriptions)} accent="warning" />
                  </div>
                </div>
                <div>
                  <h3 className="font-display font-bold text-white mb-3">ACTIVITY</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    <StatBox label="Users Who Unlocked Picks" value={fmt(growth.activity.unlocking_users)} />
                    <StatBox label="Membership Rows" value={fmt(growth.activity.membership_rows)} />
                    <StatBox label="Subscribing Users" value={fmt(growth.subscriptions.subscribing_users)} />
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* USERS */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
            <StatBox label="Total Users" value={String(totalUsers)} />
            <StatBox label="Verified" value={String(verifiedUsers)} />
            <StatBox label="Admins" value={String(profiles.filter((p) => p.is_admin).length)} />
          </div>
          <div className="space-y-2">
            {profiles.map((p) => (
              <div key={p.id} className="flex items-center justify-between p-3 rounded-xl bg-gradient-card border border-ink-700">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-gradient-gold flex items-center justify-center font-display font-black text-ink-950 text-sm">
                    {p.username.charAt(0)}
                  </div>
                  <div>
                    <div className="font-semibold text-white text-sm">@{p.username} {p.is_verified && <span className="text-gold-400">✓</span>}</div>
                    <div className="text-xs text-ink-400">{p.state || 'Unknown state'} — {p.email}</div>
                  </div>
                </div>
                <div className="flex gap-2">
                  {p.is_admin && <span className="text-xs font-bold px-2 py-1 rounded bg-gold-400/20 text-gold-400">ADMIN</span>}
                  {p.is_verified && <span className="text-xs font-bold px-2 py-1 rounded bg-success-500/20 text-success-500">VERIFIED</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PICKS */}
      {tab === 'picks' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatBox label="Total Picks" value={String(totalPicks)} />
            <StatBox label="Flagged" value={String(flaggedPicks)} accent="error" />
            <StatBox label="On Watch" value={String(watchPicks)} accent="warning" />
            <StatBox label="Locked" value={String(lockedPicks)} />
          </div>
          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <h3 className="font-display font-bold text-white mb-3">PICKS BY SPORT</h3>
            <div className="space-y-2">
              {Object.entries(sportBreakdown).map(([sport, count]) => (
                <div key={sport} className="flex items-center justify-between">
                  <span className="text-ink-300 text-sm">{sport}</span>
                  <div className="flex items-center gap-2 flex-1 ml-4">
                    <div className="flex-1 h-2 rounded-full bg-ink-800 overflow-hidden">
                      <div className="h-full bg-gradient-gold" style={{ width: `${(count / totalPicks) * 100}%` }} />
                    </div>
                    <span className="text-white font-bold text-sm w-8 text-right">{count}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* GRADING & INTEGRITY */}
      {tab === 'grading' && (() => {
        async function selectGradingGame(gameId: string) {
          setSelectedGradingGame(gameId);
          setGradingMessage(null);
          setGradingError('');
          setGradingResults({});
          setGradingReasons({});
          if (!gameId) {
            setGradingGamePicks([]);
            return;
          }
          const { data } = await supabase
            .from('picks')
            .select('*')
            .eq('game_id', gameId)
            .order('submitted_at', { ascending: false });
          setGradingGamePicks((data as Pick[]) || []);
        }

        async function applyResult(pick: Pick) {
          const newResult = gradingResults[pick.id];
          const reason = (gradingReasons[pick.id] || '').trim();
          if (!newResult) {
            setGradingError('Choose WIN, LOSS, PUSH, or VOID first.');
            return;
          }
          if (reason.length < 3) {
            setGradingError('A reason of at least 3 characters is required for every correction.');
            return;
          }
          setGradingBusyId(pick.id);
          setGradingError('');
          setGradingMessage(null);
          const { error } = await supabase.rpc('admin_correct_pick_result', {
            p_pick_id: pick.id,
            p_new_result: newResult,
            p_reason: reason,
          });
          setGradingBusyId(null);
          if (error) {
            if (error.message.includes('NOT_AUTHORIZED')) setGradingError('Admin access required.');
            else if (error.message.includes('REASON_REQUIRED')) setGradingError('A reason of at least 3 characters is required.');
            else if (error.message.includes('INVALID_RESULT')) setGradingError('Result must be WIN, LOSS, PUSH, or VOID.');
            else setGradingError('Could not apply the correction. Please try again.');
            return;
          }
          setGradingGamePicks((prev) =>
            prev.map((p) => (p.id === pick.id ? { ...p, result: newResult, graded_at: new Date().toISOString(), grading_source: 'admin' } : p))
          );
          setGradingMessage(`Pick by @${pick.username} set to ${newResult}. The change was recorded in the grading history.`);
          setGradingResults((prev) => ({ ...prev, [pick.id]: '' }));
          setGradingReasons((prev) => ({ ...prev, [pick.id]: '' }));
        }

        async function openHistory(pick: Pick) {
          setHistoryPick(pick);
          setHistoryRows([]);
          setHistoryLoading(true);
          const { data, error } = await supabase.rpc('get_grading_history', { p_pick_id: pick.id });
          setHistoryLoading(false);
          if (!error) setHistoryRows((data as GradingHistoryRow[]) || []);
        }

        const nowMs = Date.now();
        const startedGames = gradingGames.filter((g) => new Date(g.commence_time).getTime() <= nowMs);

        return (
          <div className="space-y-4">
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-2">GRADING OVERSIGHT</h3>
              <p className="text-sm text-ink-400">
                Review picks for completed games. Normal grading happens automatically from verified final scores; use this
                screen only to review pending picks on finished games or to correct a wrong result. Every change requires a
                written reason and is permanently recorded in the grading history.
              </p>
            </div>

            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-2">AUTOMATED GRADING RUNS</h3>
              <p className="text-sm text-ink-400 mb-3">
                The server runs grading automatically every 5 minutes. Each run is logged here — status, how many picks
                were graded, and any errors. Picks stay pending when results are missing; the next run retries safely.
              </p>
              {gradingRuns.length === 0 ? (
                <p className="text-sm text-ink-500">No grading runs recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto scrollbar-thin">
                  {gradingRuns.map((r) => (
                    <div key={r.run_id} className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800/50 text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold px-2 py-0.5 rounded ${
                          r.status === 'success' ? 'bg-success-500/20 text-success-500' :
                          r.status === 'error' ? 'bg-error-500/20 text-error-500' :
                          'bg-warning-500/20 text-warning-500'
                        }`}>{r.status.toUpperCase()}</span>
                        <span className="text-ink-400">{r.trigger_source}</span>
                        <span className="text-ink-500">{new Date(r.started_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-gold-400 font-bold">{r.graded_count} graded</span>
                        <span className="text-ink-400">{r.pending_count} pending</span>
                        {r.error_message && <span className="text-error-500" title={r.error_message}>⚠ error</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-2">COMPLETED GAMES WITH PENDING PICKS</h3>
              <p className="text-sm text-ink-400 mb-3">
                These games are finished but picks are still pending — usually because final results are not yet
                available from the data provider. Grading retries automatically; use the corrections panel below if a
                result never arrives.
              </p>
              {awaitingGames.length === 0 ? (
                <p className="text-sm text-success-500">Nothing waiting — every completed game is fully graded.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto scrollbar-thin">
                  {awaitingGames.map(({ game, pending }) => (
                    <div key={game.id} className="flex items-center justify-between p-2.5 rounded-lg bg-ink-800/50 text-xs">
                      <span className="text-white font-semibold">
                        {game.sport_name}: {game.away_team} vs {game.home_team}
                        <span className="text-ink-500 ml-2">{game.game_date}</span>
                      </span>
                      <span className="text-warning-500 font-bold">{pending} pending</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mb-2">
              <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Completed Game</label>
              <select
                value={selectedGradingGame}
                onChange={(e) => selectGradingGame(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white focus:border-gold-400 focus:outline-none"
              >
                <option value="">— Select a game that has started —</option>
                {startedGames.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.sport_name}: {g.away_team} vs {g.home_team} — {g.game_date}
                    {g.status !== 'completed' ? ` (${g.status})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {gradingError && (
              <div className="p-3 rounded-lg bg-error-500/10 border border-error-500/30 flex items-center gap-2">
                <AlertCircle size={14} className="text-error-500 flex-shrink-0" />
                <span className="text-xs text-error-500">{gradingError}</span>
              </div>
            )}
            {gradingMessage && (
              <div className="p-3 rounded-lg bg-success-500/10 border border-success-500/30 flex items-center gap-2">
                <Check size={14} className="text-success-500 flex-shrink-0" />
                <span className="text-xs text-success-500">{gradingMessage}</span>
              </div>
            )}

            {selectedGradingGame && gradingGamePicks.length === 0 && (
              <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
                <p className="text-ink-400">No picks on this game.</p>
              </div>
            )}

            {selectedGradingGame && gradingGamePicks.length > 0 && (
              <div className="space-y-2">
                {gradingGamePicks.map((pick) => {
                  const isPending = pick.result === 'pending';
                  const current = gradingResults[pick.id] || '';
                  return (
                    <div key={pick.id} className={`p-4 rounded-xl border ${isPending ? 'bg-gradient-card border-warning-500/30' : 'bg-gradient-card border-ink-700'}`}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white">
                            @{pick.username} — {pick.market}: {pick.selection} {pick.line} ({pick.odds})
                            {pick.units && pick.units > 1 ? ` · ${pick.units}u` : ''}
                          </div>
                          <div className="text-xs text-ink-400 mt-0.5">
                            Submitted {new Date(pick.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                            {pick.graded_at && ` · Graded ${new Date(pick.graded_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} via ${pick.grading_source || 'unknown'}`}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                          <span className={`text-xs font-bold px-2.5 py-1 rounded ${
                            pick.result === 'WIN' ? 'bg-success-500/20 text-success-500' :
                            pick.result === 'LOSS' ? 'bg-error-500/20 text-error-500' :
                            pick.result === 'PUSH' ? 'bg-warning-500/20 text-warning-500' :
                            pick.result === 'VOID' ? 'bg-ink-700 text-ink-300' :
                            'bg-warning-500/20 text-warning-500'
                          }`}>
                            {pick.result.toUpperCase()}
                          </span>
                          <button
                            onClick={() => openHistory(pick)}
                            className="flex items-center gap-1 text-xs font-semibold text-ink-300 hover:text-gold-400 transition-colors"
                          >
                            <History size={12} />
                            History
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-col md:flex-row md:items-center gap-2">
                        <select
                          value={current}
                          onChange={(e) => setGradingResults((prev) => ({ ...prev, [pick.id]: e.target.value }))}
                          className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
                        >
                          <option value="">Set result…</option>
                          <option value="WIN">WIN</option>
                          <option value="LOSS">LOSS</option>
                          <option value="PUSH">PUSH</option>
                          <option value="VOID">VOID (exclude from records)</option>
                        </select>
                        <input
                          type="text"
                          value={gradingReasons[pick.id] || ''}
                          onChange={(e) => setGradingReasons((prev) => ({ ...prev, [pick.id]: e.target.value }))}
                          placeholder="Reason (required, min 3 characters)"
                          className="flex-1 px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
                        />
                        <button
                          onClick={() => applyResult(pick)}
                          disabled={gradingBusyId === pick.id}
                          className="px-4 py-2 rounded-lg bg-gradient-gold text-ink-950 text-xs font-display font-bold hover:shadow-gold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {gradingBusyId === pick.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                          APPLY
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* History modal */}
            {historyPick && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={() => setHistoryPick(null)}>
                <div className="w-full max-w-lg rounded-2xl bg-gradient-card border border-ink-700 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-between p-5 border-b border-ink-700">
                    <div>
                      <h3 className="font-display font-black text-lg text-white">GRADING HISTORY</h3>
                      <p className="text-xs text-ink-400 mt-0.5">
                        @{historyPick.username} — {historyPick.market}: {historyPick.selection}
                      </p>
                    </div>
                    <button onClick={() => setHistoryPick(null)} className="text-ink-400 hover:text-white text-xl leading-none">×</button>
                  </div>
                  <div className="p-5 max-h-80 overflow-y-auto scrollbar-thin">
                    {historyLoading ? (
                      <div className="py-8 text-center"><Loader2 size={20} className="animate-spin mx-auto text-gold-400" /></div>
                    ) : historyRows.length === 0 ? (
                      <p className="text-ink-400 text-sm text-center py-6">No grading events recorded for this pick yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {historyRows.map((row, i) => (
                          <div key={i} className="p-3 rounded-lg bg-ink-800/50 text-sm">
                            <div className="flex items-center justify-between">
                              <span className="text-ink-300">
                                {row.old_result ? row.old_result.toUpperCase() : '—'}
                                <span className="text-ink-500 mx-1.5">→</span>
                                <span className="font-bold text-white">{(row.new_result || '').toUpperCase()}</span>
                              </span>
                              <span className="text-xs text-ink-500">{new Date(row.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                            </div>
                            <div className="text-xs text-ink-400 mt-1">Source: {row.source || '—'}</div>
                            {row.reason && <div className="text-xs text-ink-300 mt-0.5">Reason: {row.reason}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* CREATOR FUND */}
      {tab === 'creator-fund' && (
        <div className="space-y-4">
          <div className="p-6 rounded-xl bg-gradient-card border border-ink-700">
            <h3 className="font-display font-bold text-white mb-2">CURRENT FUND BALANCE</h3>
            <div className="text-5xl font-display font-black text-gradient-gold">
              {creatorFund ? formatCurrency(creatorFund.total_balance) : '—'}
            </div>
            <div className="text-sm text-success-500 mt-2">+ {creatorFund ? formatCurrency(creatorFund.monthly_addition) : ''} this month</div>
          </div>

          {/* Payout simulation */}
          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display font-bold text-white">PAYOUT SIMULATOR</h3>
              <button
                onClick={async () => {
                  setPayoutLoading(true);
                  setPayoutResult(null);
                  const fundBalance = creatorFund ? Number(creatorFund.total_balance) : 0;
                  if (fundBalance === 0) {
                    setPayoutPreview([]);
                    setPayoutResult('Fund balance is $0. Add money to the creator fund first.');
                    setPayoutLoading(false);
                    return;
                  }
                  const rawUnlockData = await supabase
                    .from('unlocked_picks')
                    .select('pick_id, user_id, picks!inner(user_id)')
                    .not('pick_id', 'is', null);
                  const unlockData = rawUnlockData.data as unknown as Array<{ pick_id: string; user_id: string; picks: { user_id: string } }> | null;
                  const rawUnlocks = unlockData || [];
                  const eligible = rawUnlocks.filter((u) => u.user_id !== u.picks?.user_id);
                  if (eligible.length === 0) {
                    setPayoutPreview([]);
                    setPayoutResult('No picks have been unlocked by other users yet. Self-unlocks don\'t count.');
                    setPayoutLoading(false);
                    return;
                  }
                  const perPickUnlocks = new Map<string, number>();
                  const creatorUnlocks = new Map<string, number>();
                  const pickOwner = new Map<string, string>();
                  for (const u of eligible) {
                    const pickId = u.pick_id;
                    const ownerId = u.picks?.user_id;
                    if (!ownerId) continue;
                    perPickUnlocks.set(pickId, (perPickUnlocks.get(pickId) || 0) + 1);
                    creatorUnlocks.set(ownerId, (creatorUnlocks.get(ownerId) || 0) + 1);
                    pickOwner.set(pickId, ownerId);
                  }
                  const totalUnlocks = eligible.length;
                  const userMap = new Map(profiles.map((p) => [p.user_id, p.username]));
                  const preview = Array.from(creatorUnlocks.entries())
                    .map(([uid, unlocks]) => {
                      const share = Math.round((unlocks / totalUnlocks) * fundBalance * 100) / 100;
                      const perPick = Array.from(perPickUnlocks.entries())
                        .filter(([pid]) => pickOwner.get(pid) === uid)
                        .map(([pid, pu]) => ({
                          pick_id: pid,
                          unlocks: pu,
                          earnings: Math.round((pu / totalUnlocks) * fundBalance * 100) / 100,
                        }));
                      return {
                        user_id: uid,
                        username: userMap.get(uid) || 'Unknown',
                        unlocks,
                        share,
                        perPick,
                      };
                    })
                    .sort((a, b) => b.share - a.share);
                  setPayoutPreview(preview);
                  setPayoutLoading(false);
                }}
                disabled={payoutLoading}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-ink-800 border border-ink-600 text-white text-sm font-semibold hover:border-gold-400/40 transition-all disabled:opacity-50"
              >
                {payoutLoading ? <Loader2 size={14} className="animate-spin" /> : <TrendingUp size={14} />}
                Preview Payout
              </button>
            </div>
            <p className="text-xs text-ink-400 mb-3">
              Formula: each creator's share = (unlocks on their picks ÷ total unlocks across all picks) × fund balance. This is a test preview only — no money is moved yet.
            </p>

            {payoutResult && (
              <div className="mb-3 p-3 rounded-lg bg-warning-500/10 border border-warning-500/30 flex items-center gap-2">
                <AlertCircle size={14} className="text-warning-500 flex-shrink-0" />
                <span className="text-xs text-warning-500">{payoutResult}</span>
              </div>
            )}

            {payoutPreview.length > 0 && (
              <>
                <div className="space-y-2 mb-4">
                  {payoutPreview.map((p, i) => (
                    <div key={p.username} className="flex items-center justify-between p-3 rounded-lg bg-ink-800/50">
                      <div className="flex items-center gap-3">
                        <span className="text-ink-400 font-bold">#{i + 1}</span>
                        <span className="font-semibold text-white">@{p.username}</span>
                        <span className="text-xs text-ink-400">{p.unlocks} unlock{p.unlocks !== 1 ? 's' : ''}</span>
                      </div>
                      <span className="text-gold-400 font-bold">{formatCurrency(p.share)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-ink-700 mb-4">
                  <span className="text-sm text-ink-300 font-semibold">Total Distributed</span>
                  <span className="text-gold-400 font-display font-black text-lg">
                    {formatCurrency(payoutPreview.reduce((sum, p) => sum + p.share, 0))}
                  </span>
                </div>
                <button
                  onClick={async () => {
                    setPayoutLoading(true);
                    setPayoutResult(null);
                    try {
                      const { data, error } = await supabase.rpc('commit_fund_payout');
                      if (error || !data?.ok) {
                        setPayoutResult(
                          error?.message?.includes('FUND_EMPTY')
                            ? 'Payout failed: the Creator Fund balance is $0.'
                            : error?.message?.includes('NO_UNLOCKS')
                              ? 'Payout failed: no eligible unlocks yet.'
                              : error?.message?.includes('NOT_AUTHORIZED')
                                ? 'Payout failed: admin access required.'
                                : 'Payout failed. Please try again.'
                        );
                      } else {
                        setCreatorFund((prev) => prev ? { ...prev, total_balance: 0 } : prev);
                        setPayoutResult(`Payout complete! ${data.creators_paid} creators paid. Fund reset to $0. Check each creator's wallet to verify amounts.`);
                        setPayoutPreview([]);
                      }
                    } catch {
                      setPayoutResult('Payout failed. Please try again.');
                    }
                    setPayoutLoading(false);
                  }}
                  disabled={payoutLoading}
                  className="w-full py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {payoutLoading ? <Loader2 size={16} className="animate-spin" /> : <DollarSign size={16} />}
                  COMMIT PAYOUT
                </button>
              </>
            )}
          </div>

          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <h3 className="font-display font-bold text-white mb-3">TOP EARNING CREATORS</h3>
            <p className="text-xs text-ink-400">
              Click "Preview Payout" above to see the full breakdown of creators ranked by their unlock share.
            </p>
          </div>
        </div>
      )}

      {/* FINANCIALS */}
      {tab === 'financials' && (() => {
        // Ledger-derived figures (source of truth), not estimates
        const report = (financialReport || {}) as Record<string, number>;
        const creditSales = Number(report.gross_credit_sales || 0);
        const stripeFeesActual = Number(report.stripe_fees || 0); // from subscription_period_fees (actual Stripe fee data)
        const netSubRevenue = Number(report.net_subscription_revenue || 0);
        const creatorSubAlloc = Number(report.creator_subscription_allocations || 0);
        const lockmartSubRevenue = Number(report.platform_subscription_revenue || 0);
        const unlockEarningsTotal = Number(report.unlock_earnings || 0);
        const fundBalance = Number(report.fund_balance || 0);
        const fundContributions = Number(report.fund_contributions || 0);
        const outstandingCreatorLiability = Number(report.outstanding_liability || 0); // available + reserved, unpaid
        const reservedWithdrawals = Number(report.reserved_withdrawals || 0);
        const completedPayouts = Number(report.paid_withdrawals || 0);
        const failedRejectedPayouts = Number(report.failed_or_rejected || 0);
        const refundTotals = Number(report.refund_totals || 0);

        const activeMemberships = memberships.filter((m) => m.status === 'active');
        const monthlyMembers = activeMemberships.filter((m) => m.billing_type === 'monthly');
        const annualMembers = activeMemberships.filter((m) => m.billing_type === 'annual');

        const monthlyRevenue = monthlyMembers.reduce((sum, m) => sum + Number(m.price), 0);
        const annualRevenueMonthly = annualMembers.reduce((sum, m) => sum + Number(m.price), 0) / 12;
        const totalMonthlyRevenue = monthlyRevenue + annualRevenueMonthly;

        const creatorFundShare = totalMonthlyRevenue * 0.5;
        const lockmartRevenue = totalMonthlyRevenue * 0.5;

        const totalTransactions = activeMemberships.length;
        const stripeFees = totalTransactions * (totalMonthlyRevenue * 0.029 + totalTransactions * 0.30);
        const stripeFeesMonthly = monthlyMembers.length * 0.30 + monthlyRevenue * 0.029;
        const stripeFeesAnnual = annualMembers.length * 0.30 + annualMembers.reduce((sum, m) => sum + Number(m.price), 0) * 0.029;
        const totalStripeFees = stripeFeesMonthly + stripeFeesAnnual / 12;

        const lockmartProfit = lockmartRevenue - totalStripeFees;

        const tierBreakdown = activeMemberships.reduce((acc, m) => {
          acc[m.plan_tier] = (acc[m.plan_tier] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);

        return (
          <div className="space-y-4">
            {/* Ledger reconciliation panel */}
            <div className="p-6 rounded-xl bg-gradient-card border border-gold-400/30">
              <h3 className="font-display font-bold text-white mb-1">LEDGER RECONCILIATION</h3>
              <p className="text-xs text-ink-400 mb-4">
                Computed directly from the financial ledger and Stripe fee records. Creator earnings are liabilities owed to creators — never LockMart revenue.
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                <StatBox label="Gross credit sales" value={formatCurrency(creditSales)} />
                <StatBox label="Stripe fees (actual)" value={formatCurrency(stripeFeesActual)} accent="error" />
                <StatBox label="Net subscription revenue" value={formatCurrency(netSubRevenue)} />
                <StatBox label="Creator subscription share (80%)" value={formatCurrency(creatorSubAlloc)} accent="gold" />
                <StatBox label="LockMart subscription share" value={formatCurrency(lockmartSubRevenue)} />
                <StatBox label="Pick unlock earnings" value={formatCurrency(unlockEarningsTotal)} accent="gold" />
                <StatBox label="Creator Fund balance" value={formatCurrency(fundBalance)} />
                <StatBox label="Fund contributions" value={formatCurrency(fundContributions)} />
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-4 border-t border-ink-700">
                <StatBox label="Outstanding creator liability" value={formatCurrency(outstandingCreatorLiability)} accent="warning" />
                <StatBox label="Reserved withdrawals" value={formatCurrency(reservedWithdrawals)} accent="warning" />
                <StatBox label="Completed payouts" value={formatCurrency(completedPayouts)} accent="success" />
                <StatBox label="Failed / rejected payouts" value={formatCurrency(failedRejectedPayouts)} accent="error" />
                <StatBox label="Refund totals" value={formatCurrency(refundTotals)} accent="error" />
              </div>
            </div>

            {/* Revenue summary */}
            <div className="p-6 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-4">MEMBERSHIP REVENUE SUMMARY</h3>
              <div className="text-5xl font-display font-black text-gradient-gold mb-4">
                {formatCurrency(totalMonthlyRevenue)}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <StatBox label="Monthly Subs" value={formatCurrency(monthlyRevenue)} />
                <StatBox label="Annual (monthly equiv.)" value={formatCurrency(annualRevenueMonthly)} />
                <StatBox label="Active Members" value={String(activeMemberships.length)} />
                <StatBox label="Avg per Member" value={activeMemberships.length > 0 ? formatCurrency(totalMonthlyRevenue / activeMemberships.length) : '$0.00'} />
              </div>
            </div>

            {/* Revenue split */}
            <div className="p-6 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-4">REVENUE SPLIT (50/50)</h3>
              <div className="flex items-center gap-4 mb-4">
                <div className="flex-1 h-8 rounded-lg overflow-hidden flex">
                  <div className="h-full bg-gradient-gold flex items-center justify-center text-xs font-bold text-ink-950" style={{ width: '50%' }}>50%</div>
                  <div className="h-full bg-blue-500 flex items-center justify-center text-xs font-bold text-white" style={{ width: '50%' }}>50%</div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-gold-400/10 border border-gold-400/30">
                  <div className="text-xs font-semibold text-gold-400 uppercase tracking-wider mb-1">Creator Fund Share</div>
                  <div className="text-3xl font-display font-black text-gold-400">{formatCurrency(creatorFundShare)}</div>
                  <div className="text-xs text-ink-400 mt-1">50% of membership revenue</div>
                </div>
                <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/30">
                  <div className="text-xs font-semibold text-blue-400 uppercase tracking-wider mb-1">Lockmart Revenue</div>
                  <div className="text-3xl font-display font-black text-blue-400">{formatCurrency(lockmartRevenue)}</div>
                  <div className="text-xs text-ink-400 mt-1">50% of membership revenue</div>
                </div>
              </div>
            </div>

            {/* Fees and deductions */}
            <div className="p-6 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-4">MONTHLY FEES & DEDUCTIONS</h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 rounded-lg bg-ink-800/50">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-8 rounded-full bg-error-500" />
                    <div>
                      <div className="font-semibold text-white text-sm">Stripe Processing Fees</div>
                      <div className="text-xs text-ink-400">2.9% + $0.30 per transaction</div>
                    </div>
                  </div>
                  <div className="text-error-500 font-display font-bold text-lg">-{formatCurrency(totalStripeFees)}</div>
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-ink-700 flex items-center justify-between">
                <span className="text-ink-300 font-semibold text-sm">Total Monthly Deductions</span>
                <span className="text-error-500 font-display font-black text-xl">-{formatCurrency(totalStripeFees)}</span>
              </div>
            </div>

            {/* Lockmart profit */}
            <div className="p-6 rounded-xl bg-gradient-to-br from-blue-500/20 to-ink-900 border border-blue-500/40">
              <h3 className="font-display font-bold text-blue-400 mb-2">LOCKMART MONTHLY PROFIT</h3>
              <div className="text-5xl font-display font-black text-white mb-3">
                {formatCurrency(lockmartProfit)}
              </div>
              <div className="text-sm text-ink-300">
                Lockmart revenue ({formatCurrency(lockmartRevenue)}) minus Stripe fees ({formatCurrency(totalStripeFees)})
              </div>
            </div>

            {/* Tier breakdown */}
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h3 className="font-display font-bold text-white mb-3">MEMBERSHIP TIERS</h3>
              <div className="space-y-2">
                {Object.entries(tierBreakdown).map(([tier, count]) => (
                  <div key={tier} className="flex items-center justify-between p-2 rounded-lg bg-ink-800/50">
                    <span className="text-ink-300 text-sm capitalize font-semibold">{tier}</span>
                    <span className="text-white font-bold text-sm">{count} member{count !== 1 ? 's' : ''}</span>
                  </div>
                ))}
                {Object.keys(tierBreakdown).length === 0 && (
                  <p className="text-ink-400 text-sm">No active memberships.</p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* PAYOUT MANAGEMENT */}
      {tab === 'payouts' && (() => {
        if (!payoutsLoaded && !payoutsLoading) {
          loadPayouts();
        }

        const usernameFor = (userId: string) => profiles.find((p) => p.user_id === userId)?.username || 'Unknown';

        const filtered = payoutRequests.filter((r) => {
          if (payoutFilter !== 'all' && r.status !== payoutFilter) return false;
          if (payoutCreatorFilter.trim()) {
            const q = payoutCreatorFilter.trim().toLowerCase();
            const un = usernameFor(r.creator_id).toLowerCase();
            if (!un.includes(q) && !r.creator_id.toLowerCase().includes(q)) return false;
          }
          const d = new Date(r.requested_at);
          if (payoutDateFrom && d < new Date(payoutDateFrom)) return false;
          if (payoutDateTo && d > new Date(payoutDateTo + 'T23:59:59')) return false;
          if (payoutMinAmount && Number(r.amount) < parseFloat(payoutMinAmount)) return false;
          return true;
        });

        const counts = {
          pending: payoutRequests.filter((r) => r.status === 'pending').length,
          approved: payoutRequests.filter((r) => r.status === 'approved').length,
          processing: payoutRequests.filter((r) => r.status === 'processing').length,
          paid: payoutRequests.filter((r) => r.status === 'paid').length,
          rejected: payoutRequests.filter((r) => r.status === 'rejected').length,
          failed: payoutRequests.filter((r) => r.status === 'failed').length,
        };
        const reservedTotal = payoutRequests
          .filter((r) => ['pending', 'approved', 'processing'].includes(r.status))
          .reduce((s, r) => s + Number(r.amount), 0);
        const paidTotal = payoutRequests.filter((r) => r.status === 'paid').reduce((s, r) => s + Number(r.amount), 0);

        const statusStyle: Record<string, string> = {
          pending: 'bg-warning-500/20 text-warning-500',
          approved: 'bg-gold-400/20 text-gold-400',
          processing: 'bg-warning-500/20 text-warning-500',
          paid: 'bg-success-500/20 text-success-500',
          rejected: 'bg-error-500/20 text-error-500',
          failed: 'bg-error-500/20 text-error-500',
        };

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
              <StatBox label="Pending" value={String(counts.pending)} accent="warning" />
              <StatBox label="Approved" value={String(counts.approved)} accent="gold" />
              <StatBox label="Processing" value={String(counts.processing)} accent="warning" />
              <StatBox label="Paid" value={String(counts.paid)} accent="success" />
              <StatBox label="Rejected" value={String(counts.rejected)} />
              <StatBox label="Failed" value={String(counts.failed)} accent="error" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <StatBox label="Reserved (outstanding liability)" value={formatCurrency(reservedTotal)} accent="warning" />
              <StatBox label="Total paid out" value={formatCurrency(paidTotal)} accent="success" />
            </div>

            {payoutError && (
              <div className="p-3 rounded-lg bg-error-500/10 border border-error-500/30 text-sm text-error-500">{payoutError}</div>
            )}
            {payoutMessage && (
              <div className="p-3 rounded-lg bg-success-500/10 border border-success-500/30 text-sm text-success-500">{payoutMessage}</div>
            )}

            {/* Filters */}
            <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
              <div className="flex flex-wrap gap-2 mb-3">
                {(['all', 'pending', 'approved', 'processing', 'paid', 'rejected', 'failed'] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setPayoutFilter(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      payoutFilter === s ? 'bg-gradient-gold text-ink-950' : 'bg-ink-800 text-ink-300 hover:text-white'
                    }`}
                  >
                    {s.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <input
                  value={payoutCreatorFilter}
                  onChange={(e) => setPayoutCreatorFilter(e.target.value)}
                  placeholder="Creator username…"
                  className="px-3 py-2 rounded-lg bg-ink-900 border border-ink-600 text-white text-xs placeholder:text-ink-500 focus:border-gold-400/60 focus:outline-none"
                />
                <input
                  type="date"
                  value={payoutDateFrom}
                  onChange={(e) => setPayoutDateFrom(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-ink-900 border border-ink-600 text-white text-xs focus:border-gold-400/60 focus:outline-none"
                />
                <input
                  type="date"
                  value={payoutDateTo}
                  onChange={(e) => setPayoutDateTo(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-ink-900 border border-ink-600 text-white text-xs focus:border-gold-400/60 focus:outline-none"
                />
                <input
                  type="number"
                  value={payoutMinAmount}
                  onChange={(e) => setPayoutMinAmount(e.target.value)}
                  placeholder="Min amount…"
                  className="px-3 py-2 rounded-lg bg-ink-900 border border-ink-600 text-white text-xs placeholder:text-ink-500 focus:border-gold-400/60 focus:outline-none"
                />
              </div>
            </div>

            {payoutsLoading && (
              <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
                <Loader2 size={24} className="animate-spin mx-auto text-gold-400" />
              </div>
            )}

            {!payoutsLoading && filtered.length === 0 && (
              <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
                <p className="text-ink-400">No withdrawal requests match.</p>
              </div>
            )}

            {filtered.map((r) => {
              const events = payoutEvents.filter((e) => e.request_id === r.id);
              const isPending = r.status === 'pending';
              const isApprovedOrProcessing = r.status === 'approved' || r.status === 'processing';
              return (
                <div key={r.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700">
                  <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-3">
                      <span className="font-display font-black text-lg text-white">@{usernameFor(r.creator_id)}</span>
                      <span className="font-bold text-gold-400">{formatCurrency(Number(r.amount))}</span>
                      <span className={`text-xs font-bold px-2 py-1 rounded ${statusStyle[r.status] || 'bg-ink-700 text-ink-400'}`}>
                        {r.status.toUpperCase()}
                      </span>
                    </div>
                    <span className="text-xs text-ink-400">
                      Requested {new Date(r.requested_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </div>

                  {r.rejection_reason && (
                    <div className="mb-3 p-2 rounded-lg bg-error-500/10 text-xs text-error-500">
                      Reason: {r.rejection_reason}
                    </div>
                  )}
                  {r.stripe_payout_reference && (
                    <div className="mb-3 text-xs text-ink-400 break-all">
                      Stripe reference: <span className="text-ink-300">{r.stripe_payout_reference}</span>
                    </div>
                  )}

                  {(isPending || isApprovedOrProcessing) && (
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      {isPending && (
                        <button
                          onClick={() => payoutAction(r.id, 'approve')}
                          disabled={payoutBusyId === r.id}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-success-500/20 text-success-500 text-xs font-bold hover:bg-success-500/30 transition-all disabled:opacity-50"
                        >
                          {payoutBusyId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                          APPROVE
                        </button>
                      )}
                      {isPending && (
                        <button
                          onClick={() => { setPayoutRejectId(r.id); setPayoutRejectReason(''); }}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-error-500/20 text-error-500 text-xs font-bold hover:bg-error-500/30 transition-all"
                        >
                          <Ban size={14} /> REJECT
                        </button>
                      )}
                      {isPending && (
                        <button
                          onClick={() => payoutAction(r.id, 'processing')}
                          disabled={payoutBusyId === r.id}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink-800 border border-ink-600 text-ink-300 text-xs font-bold hover:border-warning-500/50 transition-all disabled:opacity-50"
                        >
                          MARK PROCESSING
                        </button>
                      )}
                      {isApprovedOrProcessing && (
                        <>
                          {payoutRefId === r.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                value={payoutRefInput}
                                onChange={(e) => setPayoutRefInput(e.target.value)}
                                placeholder="Stripe payout reference (po_…)"
                                className="px-3 py-2 rounded-lg bg-ink-900 border border-ink-600 text-white text-xs placeholder:text-ink-500 focus:border-gold-400/60 focus:outline-none w-56"
                              />
                              <button
                                onClick={() => payoutAction(r.id, 'paid', { reference: payoutRefInput.trim() || undefined })}
                                disabled={payoutBusyId === r.id}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-success-500/20 text-success-500 text-xs font-bold hover:bg-success-500/30 transition-all disabled:opacity-50"
                              >
                                {payoutBusyId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                CONFIRM PAID
                              </button>
                              <button
                                onClick={() => { setPayoutRefId(null); setPayoutRefInput(''); }}
                                className="text-xs text-ink-400 hover:text-white"
                              >
                                cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => { setPayoutRefId(r.id); setPayoutRefInput(''); }}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-success-500/20 text-success-500 text-xs font-bold hover:bg-success-500/30 transition-all"
                            >
                              <Landmark size={14} /> MARK PAID
                            </button>
                          )}
                          <button
                            onClick={() => payoutAction(r.id, 'failed', { reason: 'Stripe payout failed' })}
                            disabled={payoutBusyId === r.id}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-error-500/20 text-error-500 text-xs font-bold hover:bg-error-500/30 transition-all disabled:opacity-50"
                          >
                            <XCircle size={14} /> MARK FAILED
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {payoutRejectId === r.id && (
                    <div className="mb-3 p-3 rounded-lg bg-ink-800 border border-error-500/30">
                      <label className="block text-xs font-semibold text-ink-300 mb-1.5">Rejection reason (required, sent to the creator)</label>
                      <textarea
                        value={payoutRejectReason}
                        onChange={(e) => setPayoutRejectReason(e.target.value)}
                        rows={2}
                        className="w-full px-3 py-2 rounded-lg bg-ink-900 border border-ink-600 text-white text-xs focus:border-error-500/60 focus:outline-none"
                        placeholder="Explain why this withdrawal is being rejected…"
                      />
                      <div className="flex justify-end gap-2 mt-2">
                        <button onClick={() => setPayoutRejectId(null)} className="px-3 py-1.5 text-xs text-ink-400 hover:text-white">cancel</button>
                        <button
                          onClick={() => payoutAction(r.id, 'reject', { reason: payoutRejectReason })}
                          disabled={payoutBusyId === r.id || payoutRejectReason.trim().length < 3}
                          className="px-4 py-1.5 rounded-lg bg-error-500/20 text-error-500 text-xs font-bold hover:bg-error-500/30 transition-all disabled:opacity-50"
                        >
                          CONFIRM REJECTION
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Audit trail */}
                  {events.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-ink-400 hover:text-white select-none">
                        Audit trail ({events.length} event{events.length !== 1 ? 's' : ''})
                      </summary>
                      <div className="mt-2 space-y-1 pl-3 border-l border-ink-700">
                        {events.map((e) => (
                          <div key={e.id} className="text-ink-400">
                            <span className="text-ink-300 font-semibold">{e.action.replace(/_/g, ' ')}</span>
                            {' — '}@{e.actor_username || 'system'}
                            {' · '}
                            {new Date(e.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                            {e.reason && <span className="text-ink-500"> · {e.reason}</span>}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* REFUND REVIEW */}
      {tab === 'refunds' && (() => {
        async function loadRefunds() {
          setRefundsLoading(true);
          const { data, error } = await supabase.rpc('get_refund_reviews');
          if (!error) setRefundCases((data as RefundReviewCase[]) || []);
          setRefundsLoaded(true);
          setRefundsLoading(false);
        }

        if (!refundsLoaded && !refundsLoading) {
          loadRefunds();
        }

        async function markReviewed(reviewId: string) {
          setReviewingId(reviewId);
          const { error } = await supabase.rpc('mark_refund_reviewed', { p_review_id: reviewId });
          if (!error) {
            setRefundCases((prev) =>
              prev.map((c) => (c.review_id === reviewId ? { ...c, review_status: 'reviewed' } : c))
            );
          }
          setReviewingId(null);
        }

        const pending = refundCases.filter((c) => c.review_status === 'pending');
        const resolved = refundCases.filter((c) => c.review_status !== 'pending');

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <StatBox label="Needs Review" value={String(pending.length)} accent="warning" />
              <StatBox label="Auto-Resolved" value={String(refundCases.filter((c) => c.review_status === 'auto_resolved').length)} />
              <StatBox label="Reviewed" value={String(refundCases.filter((c) => c.review_status === 'reviewed').length)} />
            </div>
            <p className="text-xs text-ink-400">
              Unused credits are removed automatically when a bundle is refunded. Cases where credits were already spent (or could not be attributed) are listed here — no credits beyond the unused remainder are ever deducted automatically, and creator earnings are never reversed automatically.
            </p>

            {refundsLoading && (
              <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
                <Loader2 size={24} className="animate-spin mx-auto text-gold-400" />
              </div>
            )}

            {!refundsLoading && refundCases.length === 0 && (
              <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
                <p className="text-ink-400">No refunds recorded yet.</p>
              </div>
            )}

            {pending.map((c) => (
              <div key={c.review_id} className="p-4 rounded-xl bg-gradient-card border border-warning-500/30">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold px-2 py-1 rounded bg-warning-500/20 text-warning-500">NEEDS REVIEW</span>
                  <span className="text-xs text-ink-400">
                    {new Date(c.refund_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                  <div>
                    <div className="text-xs text-ink-400 font-semibold mb-0.5">User</div>
                    <div className="text-white font-semibold">@{c.username || 'Unknown'}</div>
                    <div className="text-xs text-ink-500">{c.user_email || ''}</div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-400 font-semibold mb-0.5">Original Purchase</div>
                    <div className="text-white">{c.bundle_size ?? '?'} credits — {formatCurrency(Number(c.payment_amount ?? 0))}</div>
                    <div className="text-xs text-ink-500">
                      {c.purchase_date ? new Date(c.purchase_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-400 font-semibold mb-0.5">Refund / Credits</div>
                    <div className="text-error-500 font-bold">{formatCurrency(Number(c.refund_amount))} refunded</div>
                    <div className="text-xs text-ink-400">
                      {c.credits_issued} issued · {c.credits_spent} spent · {c.credits_removed} removed
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-400 font-semibold mb-0.5">Stripe Reference</div>
                    <div className="text-xs text-ink-300 break-all">{c.stripe_payment_intent || '—'}</div>
                    <div className="text-xs text-ink-500 break-all">{c.stripe_refund_id || '—'}</div>
                  </div>
                </div>
                <div className="mt-3 p-2 rounded-lg bg-ink-800/50 text-xs text-ink-300">
                  Reason: {c.review_reason === 'credits_already_spent'
                    ? 'Some or all credits from this purchase were already spent on unlocks.'
                    : 'Credits from this purchase could not be attributed (older purchase before per-purchase tracking).'}
                </div>
                <div className="flex justify-end mt-3">
                  <button
                    onClick={() => markReviewed(c.review_id)}
                    disabled={reviewingId === c.review_id}
                    className="px-4 py-2 rounded-lg bg-success-500/20 text-success-500 text-xs font-bold hover:bg-success-500/30 transition-all disabled:opacity-50 flex items-center gap-2"
                  >
                    {reviewingId === c.review_id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    MARK REVIEWED
                  </button>
                </div>
              </div>
            ))}

            {resolved.length > 0 && (
              <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
                <h3 className="font-display font-bold text-white mb-3">RESOLVED CASES</h3>
                <div className="space-y-2">
                  {resolved.map((c) => (
                    <div key={c.review_id} className="flex items-center justify-between p-3 rounded-lg bg-ink-800/50 text-sm">
                      <div>
                        <span className="font-semibold text-white">@{c.username || 'Unknown'}</span>
                        <span className="text-ink-400 ml-2 text-xs">
                          {formatCurrency(Number(c.refund_amount))} refunded · {c.credits_spent} credits were spent · {c.credits_removed} removed
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold px-2 py-1 rounded ${c.review_status === 'reviewed' ? 'bg-success-500/20 text-success-500' : 'bg-ink-700 text-ink-300'}`}>
                          {c.review_status === 'reviewed' ? 'REVIEWED' : 'AUTO-RESOLVED'}
                        </span>
                        <span className="text-xs text-ink-500">
                          {new Date(c.refund_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* SHARING */}
      {tab === 'sharing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatBox label="Picks Shared" value={String(picks.filter((p) => p.share_url).length)} />
            <StatBox label="Unlocked Picks" value={String(picks.filter((p) => p.result !== 'pending').length)} accent="gold" />
            <StatBox label="Copy Flags" value={String(copyFlags.length)} accent="warning" />
          </div>
          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <h3 className="font-display font-bold text-white mb-3">TOP SHARED PICKS</h3>
            <div className="space-y-2">
              {picks.filter((p) => p.share_url).slice(0, 5).map((pick) => (
                <div key={pick.id} className="flex items-center justify-between p-3 rounded-lg bg-ink-800/50">
                  <div>
                    <div className="font-semibold text-white text-sm">@{pick.username}</div>
                    <div className="text-xs text-ink-400">{pick.away_team} vs {pick.home_team} — {pick.sport_name}</div>
                  </div>
                  <div className="text-right text-sm">
                    <div className="text-gold-400 font-bold">{pick.sport_name}</div>
                    <div className="text-ink-400 text-xs">{pick.result || 'pending'}</div>
                  </div>
                </div>
              ))}
              {picks.filter((p) => p.share_url).length === 0 && (
                <p className="text-ink-400 text-sm">No picks shared yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STATES tab replaced by Compliance (Phase 5) — legacy audit log lives there now */}

      {/* COMPLIANCE (Phase 5) */}
      {tab === 'compliance' && (
        <ComplianceView
          compliance={compliance}
          loading={complianceLoading}
          busy={complianceBusy}
          message={complianceMsg}
          error={complianceError}
          onLoad={loadCompliance}
          onToggleState={async (stateCode, field, value, reason) => {
            await runComplianceAction(
              () => supabase.rpc('admin_set_state_availability', { p_state_code: stateCode, p_field: field, p_value: value, p_reason: reason }),
              `${stateCode} — ${field} ${value ? 'enabled' : 'disabled'}.`
            );
          }}
          onRestrict={async (userId, reason) => {
            await runComplianceAction(
              () => supabase.rpc('admin_restrict_account', { p_user_id: userId, p_reason: reason }),
              'Account restricted. All existing data, picks, and earnings are preserved.'
            );
          }}
          onRestore={async (userId, reason) => {
            await runComplianceAction(
              () => supabase.rpc('admin_restore_account', { p_user_id: userId, p_reason: reason }),
              'Account eligibility restored.'
            );
          }}
          onSetState={async (userId, stateCode, reason) => {
            await runComplianceAction(
              () => supabase.rpc('admin_set_user_state', { p_user_id: userId, p_state_code: stateCode, p_reason: reason }),
              'User state set; open reviews resolved.'
            );
          }}
          onResolveReview={async (reviewId, note) => {
            await runComplianceAction(
              () => supabase.rpc('admin_resolve_review', { p_review_id: reviewId, p_note: note }),
              'Review resolved.'
            );
          }}
        />
      )}

      {/* COPY FLAGS */}
      {tab === 'copy-flags' && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <StatBox label="Flagged" value={String(copyFlags.filter((f) => f.review_status === 'FLAGGED').length)} accent="error" />
            <StatBox label="On Watch" value={String(copyFlags.filter((f) => f.review_status === 'WATCH').length)} accent="warning" />
            <StatBox label="Resolved" value={String(copyFlags.filter((f) => f.review_status === 'ADMIN REVIEW').length)} />
          </div>
          {copyFlags.length === 0 ? (
            <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
              <p className="text-ink-400">No copy flags detected.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {copyFlags.map((flag) => (
                <div key={flag.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700">
                  <div className="flex items-center justify-between mb-3">
                    <span className={`text-xs font-bold px-2 py-1 rounded ${
                      flag.review_status === 'FLAGGED' ? 'bg-error-500/20 text-error-500' :
                      'bg-warning-500/20 text-warning-500'
                    }`}>{flag.review_status}</span>
                    <span className="text-xs text-ink-400">{flag.time_diff_minutes} min difference</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <div className="text-xs text-ink-400 font-semibold mb-1">ORIGINAL</div>
                      <div className="text-white font-semibold">@{flag.original_user}</div>
                      <div className="text-xs text-ink-400">{new Date(flag.original_time).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
                    </div>
                    <div>
                      <div className="text-xs text-ink-400 font-semibold mb-1">FLAGGED</div>
                      <div className="text-white font-semibold">@{flag.flagged_user}</div>
                      <div className="text-xs text-ink-400">{new Date(flag.flagged_time).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
                    </div>
                  </div>
                  <div className="mt-3 p-2 rounded-lg bg-ink-800/50 text-xs text-ink-300">{flag.match_detail}</div>
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => handleCopyFlagAction(flag.id, 'confirm_legitimate')} className="px-3 py-1.5 rounded-lg bg-success-500/20 text-success-500 text-xs font-bold hover:bg-success-500/30 transition-all">Confirm Legitimate</button>
                    <button onClick={() => handleCopyFlagAction(flag.id, 'confirm_copied')} className="px-3 py-1.5 rounded-lg bg-error-500/20 text-error-500 text-xs font-bold hover:bg-error-500/30 transition-all">Confirm Copied</button>
                    <button onClick={() => handleCopyFlagAction(flag.id, 'warn_user')} className="px-3 py-1.5 rounded-lg bg-ink-700 text-ink-300 text-xs font-bold hover:text-white transition-all">Warn User</button>
                    <button onClick={() => handleCopyFlagAction(flag.id, 'suspend_user')} className="px-3 py-1.5 rounded-lg bg-error-500/20 text-error-500 text-xs font-bold hover:bg-error-500/30 transition-all">Suspend</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PLAYER STATS */}
      {tab === 'player-stats' && (
        <div className="space-y-4">
          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <h3 className="font-display font-bold text-white mb-2">PLAYER PROP RESULTS</h3>
            <p className="text-sm text-ink-400 mb-4">
              Enter player stat results after games complete to grade pending prop picks (Anytime TD, Hits, Home Runs, Strikeouts).
              Once saved, the grading system will automatically win/loss these picks.
            </p>

            {/* Game selector */}
            <div className="mb-4">
              <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Select Game</label>
              <select
                value={selectedStatsGame}
                onChange={async (e) => {
                  const gameId = e.target.value;
                  setSelectedStatsGame(gameId);
                  setStatsSaved(false);
                  if (!gameId) {
                    setPendingPropPicks([]);
                    setPlayerStats([]);
                    setStatEntries({});
                    return;
                  }
                  // Load pending prop picks for this game + existing stats
                  const [picksRes, statsRes] = await Promise.all([
                    supabase.from('picks').select('*').eq('game_id', gameId).eq('result', 'pending'),
                    supabase.from('player_stats').select('*').eq('game_id', gameId),
                  ]);
                  const gamePicks = (picksRes.data as Pick[]) || [];
                  const allPicks = gamePicks.filter((p) =>
                    ['Anytime TD', 'Hits', 'Home Runs', 'Strikeouts (P)'].includes(p.market)
                  );
                  setPendingPropPicks(allPicks);
                  setPlayerStats((statsRes.data as PlayerStat[]) || []);
                  // Initialize stat entries from existing stats
                  const entries: Record<string, { value: string; didScore: boolean }> = {};
                  for (const s of (statsRes.data as PlayerStat[]) || []) {
                    const key = `${s.player_name}:${s.market}`;
                    entries[key] = { value: String(s.actual_value), didScore: s.did_score_td };
                  }
                  setStatEntries(entries);
                }}
                className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white focus:border-gold-400 focus:outline-none"
              >
                <option value="">— Select a completed game —</option>
                {statsGames.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.sport_name}: {g.away_team} vs {g.home_team} — {g.game_date}
                  </option>
                ))}
              </select>
            </div>

            {selectedStatsGame && pendingPropPicks.length === 0 && (
              <div className="p-4 rounded-lg bg-ink-800/50 text-center">
                <p className="text-sm text-ink-400">No pending prop picks for this game.</p>
              </div>
            )}

            {selectedStatsGame && pendingPropPicks.length > 0 && (
              <>
                <div className="space-y-2 mb-4">
                  <div className="text-xs font-bold text-ink-400 uppercase mb-2">Pending Prop Picks — Enter Results</div>
                  {pendingPropPicks.map((pick) => {
                    const statKey = `${pick.selection.split(' ')[0]}:${pick.market}`;
                    const entry = statEntries[statKey] || { value: '', didScore: false };
                    return (
                      <div key={pick.id} className="flex items-center gap-3 p-3 rounded-lg bg-ink-800/50">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-white">
                            {pick.market} — {pick.selection}
                          </div>
                          {pick.line && <div className="text-xs text-ink-400">Line: {pick.line}</div>}
                        </div>
                        {pick.market === 'Anytime TD' ? (
                          <label className="flex items-center gap-2 text-sm text-ink-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={entry.didScore}
                              onChange={(e) => {
                                const k = `${pick.selection}:${pick.market}`;
                                setStatEntries((prev) => ({
                                  ...prev,
                                  [k]: { value: e.target.checked ? '1' : '0', didScore: e.target.checked },
                                }));
                              }}
                              className="w-4 h-4 accent-gold-400"
                            />
                            Scored TD
                          </label>
                        ) : (
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={entry.value}
                            onChange={(e) => {
                              const playerName = pick.selection.replace(/\s+(Over|Under)$/i, '').trim();
                              const k = `${playerName}:${pick.market}`;
                              setStatEntries((prev) => ({
                                ...prev,
                                [k]: { value: e.target.value, didScore: false },
                              }));
                            }}
                            placeholder="Actual"
                            className="w-20 px-2 py-1.5 rounded-lg bg-ink-900 border border-ink-700 text-white text-sm text-center focus:border-gold-400 focus:outline-none"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {statsSaved && (
                  <div className="mb-3 p-3 rounded-lg bg-success-500/10 border border-success-500/30 flex items-center gap-2">
                    <Trophy size={14} className="text-success-500" />
                    <span className="text-xs text-success-500">Stats saved! Prop picks will be graded on next grading run.</span>
                  </div>
                )}

                <button
                  onClick={async () => {
                    if (!selectedStatsGame) return;
                    setSavingStats(true);
                    setStatsSaved(false);
                    const game = statsGames.find((g) => g.id === selectedStatsGame);
                    if (!game) { setSavingStats(false); return; }

                    // Build upsert rows
                    const rows: Array<{ game_id: string; event_id: string; player_name: string; market: string; actual_value: number; did_score_td: boolean }> = [];
                    for (const [key, val] of Object.entries(statEntries)) {
                      const [playerName, market] = key.split(':');
                      const value = parseFloat(val.value) || 0;
                      if (val.value === '' && !val.didScore) continue;
                      rows.push({
                        game_id: selectedStatsGame,
                        event_id: game.event_id,
                        player_name: playerName,
                        market,
                        actual_value: value,
                        did_score_td: val.didScore,
                      });
                    }

                    if (rows.length > 0) {
                      await supabase.from('player_stats')
                        .upsert(rows, { onConflict: 'event_id,player_name,market' });
                    }

                    setSavingStats(false);
                    setStatsSaved(true);
                  }}
                  disabled={savingStats}
                  className="w-full py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-50"
                >
                  {savingStats ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'SAVE PLAYER STATS'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StatBox({ label, value, accent }: { label: string; value: string; accent?: 'gold' | 'error' | 'warning' | 'success' }) {
  return (
    <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
      <div className="text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1">{label}</div>
      <div className={`font-display font-black text-2xl ${accent === 'gold' ? 'text-gold-400' : accent === 'error' ? 'text-error-500' : accent === 'warning' ? 'text-warning-500' : accent === 'success' ? 'text-success-500' : 'text-white'}`}>
        {value}
      </div>
    </div>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold ${on ? 'bg-success-500/20 text-success-500' : 'bg-error-500/20 text-error-500'}`}>
      {on ? 'ON' : 'OFF'}
    </span>
  );
}
