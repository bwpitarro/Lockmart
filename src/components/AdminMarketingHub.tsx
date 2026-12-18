import { useEffect, useState, useMemo, useCallback } from 'react';
import {
  UserPlus, Megaphone, BookOpen, BarChart3, Loader2, Plus, Trash2, X,
  Search, Target, Flame, Check, ExternalLink,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { formatCurrency } from '@/lib/utils';

// ───────────────────────────── types ─────────────────────────────

interface CreatorRecruit {
  id: string;
  full_name: string;
  sport: string;
  instagram_handle: string | null;
  x_handle: string | null;
  audience_size: number | null;
  email: string | null;
  contact_info: string | null;
  status: RecruitStatus;
  outreach_count: number;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  registered_username: string | null;
  registered_at: string | null;
  internal_notes: string;
  created_at: string;
  updated_at: string;
}

type RecruitStatus =
  | 'prospect'
  | 'contacted'
  | 'interested'
  | 'follow_up_required'
  | 'registered'
  | 'active_creator'
  | 'not_interested';

const RECRUIT_STATUSES: { key: RecruitStatus; label: string; style: string }[] = [
  { key: 'prospect', label: 'Prospect', style: 'bg-ink-700 text-ink-300' },
  { key: 'contacted', label: 'Contacted', style: 'bg-gold-400/20 text-gold-400' },
  { key: 'interested', label: 'Interested', style: 'bg-success-500/20 text-success-500' },
  { key: 'follow_up_required', label: 'Follow-up Required', style: 'bg-warning-500/20 text-warning-500' },
  { key: 'registered', label: 'Registered', style: 'bg-success-500/20 text-success-500' },
  { key: 'active_creator', label: 'Active Creator', style: 'bg-success-500/20 text-success-500' },
  { key: 'not_interested', label: 'Not Interested', style: 'bg-error-500/20 text-error-500' },
];

const statusMeta = (s: string) => RECRUIT_STATUSES.find((x) => x.key === s) || RECRUIT_STATUSES[0];

interface MarketingCampaign {
  id: string;
  name: string;
  objective: string;
  target_audience: string;
  channel: string;
  budget: number;
  start_date: string | null;
  end_date: string | null;
  creator_share_link_id: string | null;
  results: string;
  created_at: string;
  updated_at: string;
}

interface ShareLinkRow {
  id: string;
  slug: string;
  label: string;
  is_active: boolean;
}

interface GrowthReport {
  p_days: number;
  totals: { total_users: number; active_users_30d: number; active_creators: number; paying_customers: number };
  current_period: {
    new_users: number; new_creators: number; first_purchases: number; repeat_purchases: number;
    bundle_revenue: number; platform_sub_revenue: number;
  };
  previous_period: {
    new_users: number; new_creators: number; first_purchases: number;
    bundle_revenue: number; platform_sub_revenue: number;
  };
  revenue_by_creator: { username: string; earnings: number }[];
  revenue_by_source: {
    referred_purchases: number; referred_revenue: number;
    organic_purchases: number; organic_revenue: number;
  };
  visitors: { visits_cur: number; unique_visitors_cur: number };
}

// ───────────────────────── recruitment tab (§2) ─────────────────────────

function RecruitSection() {
  const [recruits, setRecruits] = useState<CreatorRecruit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  // form fields
  const [fName, setFName] = useState('');
  const [fSport, setFSport] = useState('');
  const [fInstagram, setFInstagram] = useState('');
  const [fX, setFX] = useState('');
  const [fAudience, setFAudience] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fContact, setFContact] = useState('');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('creator_recruits')
      .select('*')
      .order('updated_at', { ascending: false });
    if (e) setError('Could not load the recruitment pipeline.');
    else setRecruits((data as CreatorRecruit[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function addRecruit() {
    if (!fName.trim()) {
      setFormError('Name is required.');
      return;
    }
    setSaving(true);
    setFormError('');
    const { error: e } = await supabase.from('creator_recruits').insert({
      full_name: fName.trim(),
      sport: fSport.trim(),
      instagram_handle: fInstagram.trim() || null,
      x_handle: fX.trim() || null,
      audience_size: fAudience ? Number(fAudience) : null,
      email: fEmail.trim() || null,
      contact_info: fContact.trim() || null,
    });
    setSaving(false);
    if (e) {
      setFormError('Could not add the prospect. Please try again.');
      return;
    }
    setFName(''); setFSport(''); setFInstagram(''); setFX(''); setFAudience(''); setFEmail(''); setFContact('');
    setShowForm(false);
    await load();
  }

  async function updateRecruit(id: string, patch: Partial<CreatorRecruit>) {
    const { error: e } = await supabase.from('creator_recruits').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
    if (!e) await load();
  }

  async function deleteRecruit(id: string) {
    const { error: e } = await supabase.from('creator_recruits').delete().eq('id', id);
    if (!e) await load();
  }

  async function logOutreach(r: CreatorRecruit) {
    await updateRecruit(r.id, {
      status: r.status === 'prospect' ? 'contacted' : r.status,
      outreach_count: r.outreach_count + 1,
      last_contacted_at: new Date().toISOString(),
    });
  }

  async function saveNotes(r: CreatorRecruit) {
    const draft = notesDraft[r.id];
    if (draft === undefined) return;
    await updateRecruit(r.id, { internal_notes: draft });
    setNotesDraft((prev) => {
      const next = { ...prev };
      delete next[r.id];
      return next;
    });
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recruits.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.full_name.toLowerCase().includes(q) ||
        r.sport.toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q)
      );
    });
  }, [recruits, statusFilter, search]);

  const dueFollowUps = recruits.filter(
    (r) => r.next_follow_up_at && r.status !== 'not_interested' && r.status !== 'active_creator' && new Date(r.next_follow_up_at) <= new Date()
  ).length;

  if (loading) return <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>;

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-white mb-1 flex items-center gap-2">
              <UserPlus size={18} className="text-gold-400" /> CREATOR RECRUITMENT PIPELINE
            </h3>
            <p className="text-sm text-ink-400">
              Track prospective creators and your outreach. LockMart never contacts anyone
              automatically — every message is sent by you, outside this tool. Internal notes are
              visible to administrators only.
            </p>
          </div>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex-shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all"
          >
            <Plus size={16} /> ADD PROSPECT
          </button>
        </div>
        {dueFollowUps > 0 && (
          <p className="mt-3 text-xs text-warning-500 font-semibold">
            {dueFollowUps} prospect{dueFollowUps !== 1 ? 's' : ''} due for follow-up.
          </p>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}

      {showForm && (
        <div className="p-5 rounded-xl bg-gradient-card border border-gold-400/30">
          <div className="flex items-center justify-between mb-4">
            <h4 className="font-display font-bold text-white">NEW PROSPECT</h4>
            <button onClick={() => setShowForm(false)} className="text-ink-400 hover:text-white"><X size={18} /></button>
          </div>
          {formError && <p className="mb-3 text-sm text-error-500">{formError}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input value={fName} onChange={(e) => setFName(e.target.value)} placeholder="Full name *" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fSport} onChange={(e) => setFSport(e.target.value)} placeholder="Sport (e.g. NFL)" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fInstagram} onChange={(e) => setFInstagram(e.target.value)} placeholder="Instagram handle" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fX} onChange={(e) => setFX(e.target.value)} placeholder="X handle" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fAudience} onChange={(e) => setFAudience(e.target.value)} type="number" min="0" placeholder="Audience size" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fEmail} onChange={(e) => setFEmail(e.target.value)} type="email" placeholder="Contact email" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fContact} onChange={(e) => setFContact(e.target.value)} placeholder="Other contact info (optional)" className="md:col-span-2 px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
          </div>
          <button
            onClick={addRecruit}
            disabled={saving}
            className="mt-4 px-5 py-2 rounded-lg bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all disabled:opacity-50"
          >
            {saving ? 'SAVING…' : 'ADD TO PIPELINE'}
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, sport, or email…"
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
        >
          <option value="all">All statuses</option>
          {RECRUIT_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
          <p className="text-ink-400">{recruits.length === 0 ? 'No prospects yet. Add your first creator prospect to start the pipeline.' : 'No prospects match these filters.'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => (
            <div key={r.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-display font-bold text-white">{r.full_name}</span>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded ${statusMeta(r.status).style}`}>
                      {statusMeta(r.status).label.toUpperCase()}
                    </span>
                    {r.sport && <span className="text-xs text-gold-400 font-bold">{r.sport}</span>}
                  </div>
                  <div className="text-xs text-ink-400 space-x-3 flex flex-wrap">
                    {r.email && <span>{r.email}</span>}
                    {r.instagram_handle && <span>IG: {r.instagram_handle}</span>}
                    {r.x_handle && <span>X: {r.x_handle}</span>}
                    {r.audience_size != null && <span>{r.audience_size.toLocaleString('en-US')} audience</span>}
                  </div>
                  <div className="text-xs text-ink-500 mt-1">
                    {r.outreach_count} outreach{r.outreach_count !== 1 ? 's' : ''}
                    {r.last_contacted_at && ` · last ${new Date(r.last_contacted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
                    {r.next_follow_up_at && ` · follow up ${new Date(r.next_follow_up_at + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
                    {r.registered_username && ` · registered as @${r.registered_username}`}
                  </div>
                  {r.contact_info && <div className="text-xs text-ink-500 mt-0.5">{r.contact_info}</div>}
                </div>

                <div className="flex flex-col gap-2 flex-shrink-0 lg:w-64">
                  <div className="flex gap-2">
                    <select
                      value={r.status}
                      onChange={(e) => updateRecruit(r.id, {
                        status: e.target.value as RecruitStatus,
                        ...(e.target.value === 'registered' || e.target.value === 'active_creator'
                          ? { registered_at: r.registered_at || new Date().toISOString() }
                          : {}),
                      })}
                      className="flex-1 px-2 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs focus:border-gold-400 focus:outline-none"
                    >
                      {RECRUIT_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                    <button
                      onClick={() => logOutreach(r)}
                      title="Log an outreach attempt"
                      className="px-2.5 py-1.5 rounded-lg bg-ink-800 border border-ink-600 text-gold-400 text-xs font-bold hover:border-gold-400/50 transition-all"
                    >
                      +1
                    </button>
                    <button
                      onClick={() => deleteRecruit(r.id)}
                      title="Remove prospect"
                      className="px-2 py-1.5 rounded-lg bg-ink-800 border border-error-500/30 text-error-500 text-xs hover:bg-error-500/10 transition-all"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <input
                    type="date"
                    value={r.next_follow_up_at || ''}
                    onChange={(e) => updateRecruit(r.id, { next_follow_up_at: e.target.value || null })}
                    className="px-2 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs focus:border-gold-400 focus:outline-none"
                  />
                  <input
                    value={r.registered_username || ''}
                    onChange={(e) => updateRecruit(r.id, { registered_username: e.target.value.trim() || null })}
                    placeholder="Registered username (if joined)"
                    className="px-2 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Internal notes */}
              <div className="mt-3 pt-3 border-t border-ink-700">
                <textarea
                  value={notesDraft[r.id] ?? r.internal_notes}
                  onChange={(e) => setNotesDraft((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  rows={2}
                  maxLength={2000}
                  placeholder="Internal notes (admins only) — conversation history, response, next steps…"
                  className="w-full px-3 py-2 rounded-lg bg-ink-900 border border-ink-700 text-ink-200 text-xs placeholder:text-ink-500 focus:border-gold-400 focus:outline-none resize-none"
                />
                {notesDraft[r.id] !== undefined && notesDraft[r.id] !== r.internal_notes && (
                  <button
                    onClick={() => saveNotes(r)}
                    className="mt-1.5 text-xs font-bold text-gold-400 hover:text-gold-300"
                  >
                    SAVE NOTES
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── campaigns tab (§7) ─────────────────────────

function CampaignsSection() {
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([]);
  const [links, setLinks] = useState<ShareLinkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [fName, setFName] = useState('');
  const [fObjective, setFObjective] = useState('');
  const [fAudience, setFAudience] = useState('');
  const [fChannel, setFChannel] = useState('');
  const [fBudget, setFBudget] = useState('');
  const [fStart, setFStart] = useState('');
  const [fEnd, setFEnd] = useState('');
  const [fLink, setFLink] = useState('');

  const load = useCallback(async () => {
    const [cRes, lRes] = await Promise.all([
      supabase.from('marketing_campaigns').select('*').order('created_at', { ascending: false }),
      supabase.from('creator_share_links').select('id, slug, label, is_active').order('created_at', { ascending: true }),
    ]);
    if (cRes.error) setError('Could not load campaigns.');
    else setCampaigns((cRes.data as MarketingCampaign[]) || []);
    setLinks((lRes.data as ShareLinkRow[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function addCampaign() {
    if (!fName.trim()) {
      setFormError('Campaign name is required.');
      return;
    }
    setSaving(true);
    setFormError('');
    const { error: e } = await supabase.from('marketing_campaigns').insert({
      name: fName.trim(),
      objective: fObjective.trim(),
      target_audience: fAudience.trim(),
      channel: fChannel.trim(),
      budget: fBudget ? Number(fBudget) : 0,
      start_date: fStart || null,
      end_date: fEnd || null,
      creator_share_link_id: fLink || null,
    });
    setSaving(false);
    if (e) {
      setFormError('Could not create the campaign. Please try again.');
      return;
    }
    setFName(''); setFObjective(''); setFAudience(''); setFChannel(''); setFBudget(''); setFStart(''); setFEnd(''); setFLink('');
    setShowForm(false);
    await load();
  }

  async function updateResults(c: MarketingCampaign, results: string) {
    await supabase.from('marketing_campaigns').update({ results, updated_at: new Date().toISOString() }).eq('id', c.id);
    await load();
  }

  async function deleteCampaign(id: string) {
    await supabase.from('marketing_campaigns').delete().eq('id', id);
    await load();
  }

  if (loading) return <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>;

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-white mb-1 flex items-center gap-2">
              <Megaphone size={18} className="text-gold-400" /> MARKETING CAMPAIGNS
            </h3>
            <p className="text-sm text-ink-400">
              Record-keeping only. Budgets are tracked here but LockMart never spends money,
              buys advertising, or connects ad accounts on its own.
            </p>
          </div>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex-shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all"
          >
            <Plus size={16} /> NEW CAMPAIGN
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}

      {showForm && (
        <div className="p-5 rounded-xl bg-gradient-card border border-gold-400/30">
          <div className="flex items-center justify-between mb-4">
            <h4 className="font-display font-bold text-white">NEW CAMPAIGN</h4>
            <button onClick={() => setShowForm(false)} className="text-ink-400 hover:text-white"><X size={18} /></button>
          </div>
          {formError && <p className="mb-3 text-sm text-error-500">{formError}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input value={fName} onChange={(e) => setFName(e.target.value)} placeholder="Campaign name *" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fChannel} onChange={(e) => setFChannel(e.target.value)} placeholder="Channel (e.g. Instagram, email)" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fObjective} onChange={(e) => setFObjective(e.target.value)} placeholder="Objective (e.g. creator signups)" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fAudience} onChange={(e) => setFAudience(e.target.value)} placeholder="Target audience" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <input value={fBudget} onChange={(e) => setFBudget(e.target.value)} type="number" min="0" step="0.01" placeholder="Budget (tracking only)" className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none" />
            <select value={fLink} onChange={(e) => setFLink(e.target.value)} className="px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none">
              <option value="">No linked creator link</option>
              {links.map((l) => <option key={l.id} value={l.id}>{l.label} ({l.slug})</option>)}
            </select>
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-[10px] text-ink-500 uppercase mb-1">Start</label>
                <input value={fStart} onChange={(e) => setFStart(e.target.value)} type="date" className="w-full px-2 py-2 rounded-lg bg-ink-800 border border-ink-700 text-ink-200 text-xs focus:border-gold-400 focus:outline-none" />
              </div>
              <div className="flex-1">
                <label className="block text-[10px] text-ink-500 uppercase mb-1">End</label>
                <input value={fEnd} onChange={(e) => setFEnd(e.target.value)} type="date" className="w-full px-2 py-2 rounded-lg bg-ink-800 border border-ink-700 text-ink-200 text-xs focus:border-gold-400 focus:outline-none" />
              </div>
            </div>
          </div>
          <button
            onClick={addCampaign}
            disabled={saving}
            className="mt-4 px-5 py-2 rounded-lg bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all disabled:opacity-50"
          >
            {saving ? 'SAVING…' : 'CREATE CAMPAIGN'}
          </button>
        </div>
      )}

      {campaigns.length === 0 ? (
        <div className="p-8 rounded-xl bg-ink-800 border border-ink-700 text-center">
          <p className="text-ink-400">No campaigns yet. Create one to start tracking your marketing efforts.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const link = links.find((l) => l.id === c.creator_share_link_id);
            const active = !c.end_date || new Date(c.end_date) >= new Date(new Date().toDateString());
            return (
              <div key={c.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-display font-bold text-white">{c.name}</span>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded ${active ? 'bg-success-500/20 text-success-500' : 'bg-ink-700 text-ink-400'}`}>
                        {active ? 'RUNNING' : 'ENDED'}
                      </span>
                      {c.channel && <span className="text-xs text-gold-400 font-bold">{c.channel}</span>}
                    </div>
                    <div className="text-xs text-ink-400 space-x-3 flex flex-wrap">
                      {c.objective && <span>{c.objective}</span>}
                      {c.target_audience && <span>· {c.target_audience}</span>}
                      <span>· Budget {formatCurrency(Number(c.budget))} (tracking only)</span>
                      {c.start_date && <span>· {c.start_date} → {c.end_date || 'open'}</span>}
                    </div>
                    {link && (
                      <div className="mt-1 text-xs text-ink-500 flex items-center gap-1">
                        <ExternalLink size={11} /> Linked to share link "{link.label}" (/c/{link.slug})
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => deleteCampaign(c.id)}
                    className="px-2 py-1.5 rounded-lg bg-ink-800 border border-error-500/30 text-error-500 text-xs hover:bg-error-500/10 transition-all flex-shrink-0"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <textarea
                  defaultValue={c.results}
                  onBlur={(e) => { if (e.target.value !== c.results) updateResults(c, e.target.value); }}
                  rows={2}
                  maxLength={2000}
                  placeholder="Results & conversion performance (saved when you click away)…"
                  className="mt-3 w-full px-3 py-2 rounded-lg bg-ink-900 border border-ink-700 text-ink-200 text-xs placeholder:text-ink-500 focus:border-gold-400 focus:outline-none resize-none"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── resources tab (§4) ─────────────────────────

const RESOURCE_SECTIONS: { title: string; items: { q: string; a: string }[] }[] = [
  {
    title: 'CREATOR RECRUITMENT MESSAGING',
    items: [
      {
        q: 'Outreach DM / email (copy, edit, send yourself)',
        a: 'Hi [Name] — I build LockMart, a marketplace where sports creators publish their picks behind a lock, fans unlock them with credits, and every graded result builds a public, verified record. Creators earn $0.50 every time someone unlocks one of their picks and keep 80% of their monthly subscription revenue. No fees, no minimums, and no guarantee of income — just a transparent way to get paid for picks your audience already asks for. Want a walkthrough? [Your name]',
      },
      {
        q: 'Follow-up message',
        a: 'Hi [Name] — following up on my note about LockMart. A few creators are already posting picks and building graded records. If it is useful, I can send a 10-minute demo video. Either way, good luck this weekend.',
      },
      {
        q: 'What NOT to promise (compliance)',
        a: 'Never guarantee winnings, profits, betting success, or creator income. Never describe LockMart as a sportsbook or a betting service. Always mention: picks are opinions, past performance does not guarantee future results, 18+ only, availability varies by state.',
      },
    ],
  },
  {
    title: 'ONBOARDING INSTRUCTIONS (SEND TO NEW CREATORS)',
    items: [
      {
        q: 'Getting started in 4 steps',
        a: '1) Create your profile and enable creator subscriptions — you set your monthly price and keep 80%. 2) Open any game, choose a market (spread, moneyline, total, or player prop), and lock your pick with a confidence unit (1–5). 3) Your pick stays hidden until a fan unlocks it with a credit; you earn $0.50 per unlock. 4) Share your creator link so fans land directly on your profile.',
      },
      {
        q: 'How grading works',
        a: 'Results come from verified final scores, automatically. Wins, losses, and pushes are graded exactly; your public record only counts graded picks. Pending picks never count as wins. You can edit a pick until someone unlocks it or the game begins.',
      },
      {
        q: 'How you get paid',
        a: 'Two ways: $0.50 every time a fan unlocks one of your picks, and 80% of your net monthly subscription revenue after actual Stripe processing fees. Earnings accumulate in your wallet. Withdraw from the Wallet page once your payout account is connected. There are no mandatory fees or paid creator tiers.',
      },
    ],
  },
  {
    title: 'SOCIAL POST TEMPLATES (BLACK & GOLD BRAND)',
    items: [
      {
        q: 'Creator announcement post',
        a: 'I am officially posting picks on LockMart. Every pick is locked until you unlock it — no cherry-picking, full transparency, every result graded and public. Follow my record and unlock my latest pick with the link in my bio. #LockMart',
      },
      {
        q: 'Weekly record post',
        a: '[Season] Week [N] record: [W]-[L]-[P]. Every pick graded publicly on LockMart — the good and the bad. Next week\'s card drops [day]. Locked picks are one credit to unlock; subscribe for full access.',
      },
      {
        q: 'Fan-facing post',
        a: 'Tired of screenshot pick sellers who delete their losses? LockMart grades every pick automatically from the final score and the record is permanent. My card is live for this weekend — link in bio.',
      },
    ],
  },
  {
    title: 'EMAIL OUTREACH TEMPLATES',
    items: [
      {
        q: 'Creator recruitment email',
        a: 'Subject: Get paid for your picks — transparently. Hi [Name], I am [Your name], founder of LockMart. We built a marketplace where your picks are locked until a fan pays to unlock them, results are graded automatically from official scores, and your record becomes a public, verifiable asset. You earn $0.50 per unlock and keep 80% of subscription revenue. No fees to join. Want an invite? Reply and I will set you up. — [Your name]',
      },
      {
        q: 'Fan win-back email (send only with consent)',
        a: 'Subject: Your credits are still on the bench. You have LockMart pick credits waiting — they never expire. Creators you followed have new picks locked for this weekend. Log in, browse the Creators page, and unlock your first pick. As always: picks are opinions, not betting advice. 18+.',
      },
    ],
  },
  {
    title: 'PLATFORM DESCRIPTIONS',
    items: [
      {
        q: 'Short description (social bios)',
        a: 'LockMart — the transparent pick marketplace. Locked picks, graded results, creators get paid. Not a sportsbook. 18+.',
      },
      {
        q: 'Full description (press / partnerships)',
        a: 'LockMart is a subscription-based marketplace connecting sports creators with fans. Creators publish picks that stay locked until a fan unlocks them with a credit; every result is graded automatically from verified final scores, building a public, permanent record. Creators earn $0.50 per pick unlock and keep 80% of their monthly subscription revenue after payment processing fees. LockMart never accepts wagers, facilitates betting, or holds betting funds. 18+ only. Availability varies by state.',
      },
    ],
  },
];

function ResourcesSection() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <h3 className="font-display font-bold text-white mb-1 flex items-center gap-2">
          <BookOpen size={18} className="text-gold-400" /> MARKETING RESOURCE CENTER
        </h3>
        <p className="text-sm text-ink-400">
          Copy-ready recruitment messaging, onboarding instructions, post and email templates, and
          platform descriptions — all compliant with LockMart rules: no guaranteed winnings or
          income, ever. Brand assets live in the project assets (black & gold).
        </p>
      </div>
      {RESOURCE_SECTIONS.map((section) => (
        <div key={section.title} className="p-5 rounded-xl bg-gradient-card border border-ink-700">
          <h4 className="font-display font-bold text-gold-400 text-sm tracking-wider mb-3">{section.title}</h4>
          <div className="space-y-3">
            {section.items.map((item) => (
              <details key={item.q} className="p-4 rounded-xl bg-ink-900/60 border border-ink-700 group">
                <summary className="font-semibold text-white cursor-pointer list-none flex items-center justify-between text-sm">
                  {item.q}
                  <span className="text-gold-400">+</span>
                </summary>
                <p className="text-sm text-ink-300 mt-3 leading-relaxed whitespace-pre-wrap">{item.a}</p>
                <button
                  onClick={() => copyText(section.title + item.q, item.a)}
                  className="mt-3 text-xs font-bold text-gold-400 hover:text-gold-300 transition-colors"
                >
                  {copied === section.title + item.q ? 'COPIED' : 'COPY TO CLIPBOARD'}
                </button>
              </details>
            ))}
          </div>
        </div>
      ))}
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
        <h4 className="font-display font-bold text-white text-sm mb-2">LOCKED-PICK PROMO GRAPHICS</h4>
        <p className="text-sm text-ink-400">
          Creators generate their own locked-pick promo graphics from the Promo Kit on their profile
          (Profile → CREATOR PROMO KIT) — those graphics never reveal a locked selection. Social
          images for the brand live in <span className="text-ink-300">public/</span> (social-banner-wide, social-join-square,
          social-leaderboard-square, social-main-square, social-story-vertical).
        </p>
      </div>
    </div>
  );
}

// ───────────────────── growth report tab (§9, §6) ─────────────────────

function GrowthReportSection() {
  const { profile } = useAuth();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<GrowthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (d: number) => {
    setLoading(true);
    setError('');
    const { data, error: e } = await supabase.rpc('get_admin_growth_report', { p_days: d });
    if (e) setError('Could not load the growth report. Admin access required.');
    else if (data) setReport(data as unknown as GrowthReport);
    setLoading(false);
  }, []);

  useEffect(() => { load(days); }, [days, load]);

  const money = (n: number | string | undefined) => formatCurrency(Number(n ?? 0));
  const pctChange = (cur: number, prev: number) => {
    if (prev === 0) return cur === 0 ? '0%' : 'new';
    const v = Math.round(((cur - prev) / prev) * 100);
    return `${v > 0 ? '+' : ''}${v}%`;
  };

  const hasVisitors = (report?.visitors.visits_cur || 0) > 0;

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-xl bg-gradient-card border border-ink-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-white mb-1 flex items-center gap-2">
            <BarChart3 size={18} className="text-gold-400" /> GROWTH REPORT
          </h3>
          <p className="text-sm text-ink-400">
            Built from actual ledger records — never estimated revenue. Figures below show the last {days} days
            compared with the {days} days before that.
          </p>
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="flex-shrink-0 px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm focus:border-gold-400 focus:outline-none"
        >
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last 365 days</option>
        </select>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}
      {loading && <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>}

      {report && !loading && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
              <div className="text-xs text-ink-400 uppercase mb-1">Total Users</div>
              <div className="font-display font-black text-2xl text-white">{report.totals.total_users}</div>
            </div>
            <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
              <div className="text-xs text-ink-400 uppercase mb-1">Active (30d)</div>
              <div className="font-display font-black text-2xl text-white">{report.totals.active_users_30d}</div>
            </div>
            <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
              <div className="text-xs text-ink-400 uppercase mb-1">Active Creators</div>
              <div className="font-display font-black text-2xl text-gold-400">{report.totals.active_creators}</div>
            </div>
            <div className="p-4 rounded-xl bg-gradient-card border border-ink-700">
              <div className="text-xs text-ink-400 uppercase mb-1">Paying Customers</div>
              <div className="font-display font-black text-2xl text-success-500">{report.totals.paying_customers}</div>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <h4 className="font-display font-bold text-white mb-3">LAST {report.p_days} DAYS vs PREVIOUS {report.p_days} DAYS</h4>
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full text-sm min-w-[520px]">
                <thead>
                  <tr className="text-left text-xs text-ink-400 uppercase">
                    <th className="pb-2 pr-4">Metric</th>
                    <th className="pb-2 pr-4">This period</th>
                    <th className="pb-2 pr-4">Previous</th>
                    <th className="pb-2">Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-700/60">
                  {([
                    ['New users', report.current_period.new_users, report.previous_period.new_users],
                    ['New creators', report.current_period.new_creators, report.previous_period.new_creators],
                    ['First purchases', report.current_period.first_purchases, report.previous_period.first_purchases],
                    ['Repeat purchases', report.current_period.repeat_purchases, null],
                    ['Bundle revenue', Number(report.current_period.bundle_revenue), Number(report.previous_period.bundle_revenue), 'money'],
                    ['Subscription platform share', Number(report.current_period.platform_sub_revenue), Number(report.previous_period.platform_sub_revenue), 'money'],
                  ] as [string, number, number | null, string?][]).map(([label, cur, prev, kind]) => (
                    <tr key={label}>
                      <td className="py-2 pr-4 text-ink-300">{label}</td>
                      <td className="py-2 pr-4 font-bold text-white">{kind === 'money' ? money(cur) : cur}</td>
                      <td className="py-2 pr-4 text-ink-400">{prev == null ? '—' : kind === 'money' ? money(prev) : prev}</td>
                      <td className={`py-2 font-bold ${prev == null ? 'text-ink-500' : cur >= prev ? 'text-success-500' : 'text-error-500'}`}>
                        {prev == null ? '—' : pctChange(cur, prev)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h4 className="font-display font-bold text-white mb-3">REVENUE BY CREATOR (LIFETIME UNLOCK EARNINGS)</h4>
              {report.revenue_by_creator.length === 0 ? (
                <p className="text-sm text-ink-500">No creator earnings recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {report.revenue_by_creator.map((r) => (
                    <div key={r.username} className="flex items-center justify-between text-sm">
                      <span className="text-ink-300">@{r.username}</span>
                      <span className="font-bold text-gold-400">{money(r.earnings)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
              <h4 className="font-display font-bold text-white mb-3">REVENUE BY ACQUISITION SOURCE</h4>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-ink-300">Via creator links</span>
                  <span className="font-bold text-white">{report.revenue_by_source.referred_purchases} purchases · {money(report.revenue_by_source.referred_revenue)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-300">Organic</span>
                  <span className="font-bold text-white">{report.revenue_by_source.organic_purchases} purchases · {money(report.revenue_by_source.organic_revenue)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-gradient-card border border-ink-700">
            <h4 className="font-display font-bold text-white mb-2 flex items-center gap-2">
              <Target size={16} className="text-gold-400" /> WEBSITE VISITORS (PRIVACY-SAFE COUNTING)
            </h4>
            {hasVisitors ? (
              <p className="text-sm text-ink-300">
                {report.visitors.visits_cur.toLocaleString('en-US')} page views · {report.visitors.unique_visitors_cur.toLocaleString('en-US')} unique visitors in the last {report.p_days} days.
              </p>
            ) : (
              <p className="text-sm text-ink-500">
                No page-view telemetry has been recorded in this window. Views are counted
                client-side once the tracking snippet is live (it loads automatically in the app shell).
              </p>
            )}
            <p className="text-xs text-ink-500 mt-2">
              We store only the page path and a salted, one-way hash of the visitor identifier — no
              IP addresses, no personal data, and never any pick information.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

// ───────────────────────────── hub shell ─────────────────────────────

type SectionKey = 'recruit' | 'campaigns' | 'resources' | 'report';

export default function AdminMarketingHub() {
  const [section, setSection] = useState<SectionKey>('recruit');

  const sections: { key: SectionKey; label: string; icon: typeof UserPlus }[] = [
    { key: 'recruit', label: 'Recruitment', icon: UserPlus },
    { key: 'campaigns', label: 'Campaigns', icon: Megaphone },
    { key: 'resources', label: 'Resources', icon: BookOpen },
    { key: 'report', label: 'Growth Report', icon: BarChart3 },
  ];

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
        {sections.map((s) => (
          <button
            key={s.key}
            onClick={() => setSection(s.key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-semibold text-sm whitespace-nowrap transition-all ${
              section === s.key ? 'bg-gradient-gold text-ink-950' : 'bg-ink-800 text-ink-300 hover:text-white'
            }`}
          >
            <s.icon size={15} />
            {s.label}
          </button>
        ))}
      </div>
      {section === 'recruit' && <RecruitSection />}
      {section === 'campaigns' && <CampaignsSection />}
      {section === 'resources' && <ResourcesSection />}
      {section === 'report' && <GrowthReportSection />}
    </div>
  );
}
