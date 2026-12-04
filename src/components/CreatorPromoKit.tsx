import { useEffect, useState } from 'react';
import { Share2, Copy, Check, Loader2, TrendingUp, Link2, Plus, Trash2, Power } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useCreatorLinks } from '@/lib/creatorLinks';
import { calculateRecord, formatRecord, formatWinPct, formatCurrency } from '@/lib/utils';
import type { Pick } from '@/types';

export default function CreatorPromoKit() {
  const { profile } = useAuth();
  const { links, loading: linksLoading, createLink, toggleLink, deleteLink } = useCreatorLinks();
  const [myPicks, setMyPicks] = useState<Pick[]>([]);
  const [copied, setCopied] = useState<string>('');
  const [newLabel, setNewLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [weeklyRecord, setWeeklyRecord] = useState('');

  useEffect(() => {
    async function load() {
      if (!profile) return;
      const { data } = await supabase.from('picks').select('*').eq('user_id', profile.user_id);
      const picks = (data as Pick[]) || [];
      setMyPicks(picks);

      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const recent = picks.filter(
        (p) => p.result !== 'pending' && new Date(p.submitted_at).getTime() >= weekAgo
      );
      const rec = calculateRecord(recent);
      setWeeklyRecord(rec.total > 0 ? `${formatRecord(rec)} (${formatWinPct(rec.winPercentage)} win)` : 'No graded picks yet this week');
    }
    load();
  }, [profile]);

  const record = calculateRecord(myPicks);

  async function handleCopy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  }

  async function handleCreate() {
    setCreating(true);
    setCreateError('');
    const res = await createLink(newLabel);
    setCreating(false);
    if (!res.ok) setCreateError(res.error || 'Could not create a link. Please try again.');
    else setNewLabel('');
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const mainSlug = links[0]?.slug;
  const mainLink = mainSlug ? `${origin}/c/${mainSlug}` : '';

  const caption1 = mainLink
    ? `I'm on LockMart — locked picks, real graded results. Follow my record and unlock my latest picks here: ${mainLink}`
    : `I'm on LockMart — locked picks, real graded results. Create your profile to follow along.`;
  const caption2 = mainLink
    ? `This week on LockMart: ${weeklyRecord}. Want the next pick before kickoff? ${mainLink}`
    : `This week on LockMart: ${weeklyRecord}.`;

  return (
    <div className="mb-8 p-5 rounded-2xl bg-gradient-card border border-ink-700">
      <div className="flex items-center gap-2 mb-4">
        <Share2 size={18} className="text-gold-400" />
        <h3 className="font-display font-bold text-white">PROMOTION KIT</h3>
      </div>

      {/* Verified stats graphic (text-based, real data only) */}
      <div className="mb-5 p-5 rounded-xl bg-gradient-to-br from-ink-950 via-ink-900 to-ink-950 border-2 border-gold-400/20">
        <div className="text-center mb-3">
          <span className="font-display font-black text-xl text-white">LOCK<span className="text-gradient-gold">MART</span></span>
        </div>
        <div className="text-center mb-3">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-gold-400/10 border border-gold-400/30 text-gold-400 text-xs font-display font-black tracking-widest">
            <TrendingUp size={13} /> @{profile?.username}
          </span>
        </div>
        <div className="flex items-center justify-center gap-6 text-center">
          <div>
            <div className="font-display font-black text-xl text-white">{formatRecord(record)}</div>
            <div className="text-[10px] text-ink-400 uppercase">Record</div>
          </div>
          <div>
            <div className="font-display font-black text-xl text-gold-400">{formatWinPct(record.winPercentage)}</div>
            <div className="text-[10px] text-ink-400 uppercase">Win %</div>
          </div>
          <div>
            <div className="font-display font-black text-xl text-white">{record.total}</div>
            <div className="text-[10px] text-ink-400 uppercase">Graded picks</div>
          </div>
        </div>
        <div className="mt-3 text-center text-[10px] text-ink-500">
          Verified graded results — pushes excluded from win %. Past performance does not guarantee future results.
        </div>
      </div>

      <button
        onClick={() => handleCopy(
          `@${profile?.username} on LockMart — ${formatRecord(record)} (${formatWinPct(record.winPercentage)} win) across ${record.total} graded picks.`,
          'stats'
        )}
        className="w-full mb-4 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-ink-800 border border-ink-700 text-white text-sm font-semibold hover:border-gold-400/30 transition-all"
      >
        {copied === 'stats' ? <><Check size={15} className="text-success-500" /> Copied</> : <><Copy size={15} /> Copy my verified stats</>}
      </button>

      {/* Weekly record */}
      <div className="mb-5 p-4 rounded-xl bg-ink-800/60 border border-ink-700 flex items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold text-ink-400 uppercase tracking-wider mb-0.5">My last 7 days</div>
          <div className="text-sm text-white font-semibold">{weeklyRecord}</div>
        </div>
        <button
          onClick={() => handleCopy(`Last 7 days on LockMart: ${weeklyRecord}`, 'weekly')}
          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs font-semibold hover:border-gold-400/30 transition-all"
        >
          {copied === 'weekly' ? <Check size={13} className="text-success-500" /> : <Copy size={13} />}
          {copied === 'weekly' ? 'Copied' : 'Copy'}
        </button>
      </div>

      {/* Share links */}
      <div className="mb-5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-ink-400 uppercase tracking-wider">
            <Link2 size={13} /> My share links
          </div>
          {mainLink && (
            <button
              onClick={() => handleCopy(mainLink, 'mainlink')}
              className="text-xs font-semibold text-gold-400 hover:text-gold-300"
            >
              {copied === 'mainlink' ? 'Copied!' : 'Copy main link'}
            </button>
          )}
        </div>
        {linksLoading ? (
          <div className="py-4 text-center"><Loader2 size={16} className="animate-spin mx-auto text-ink-400" /></div>
        ) : links.length === 0 ? (
          <p className="text-xs text-ink-500">No links yet. Create one to track clicks, signups and purchases.</p>
        ) : (
          <div className="space-y-2">
            {links.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-ink-800/50 border border-ink-700">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{l.label} — {origin}/c/{l.slug}</div>
                  <div className="text-[10px] text-ink-500">{l.is_active ? 'Active' : 'Paused'}</div>
                </div>
                <button onClick={() => toggleLink(l.id, !l.is_active)} title={l.is_active ? 'Pause' : 'Activate'} className="p-1.5 rounded text-ink-400 hover:text-gold-400 transition-colors">
                  <Power size={14} />
                </button>
                <button onClick={() => deleteLink(l.id)} title="Delete" className="p-1.5 rounded text-ink-400 hover:text-error-500 transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-2 mt-2">
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            maxLength={40}
            placeholder="New link label (e.g. Instagram bio)"
            className="flex-1 px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white text-xs placeholder:text-ink-500 focus:border-gold-400 focus:outline-none"
          />
          <button
            onClick={handleCreate}
            disabled={creating}
            className="flex items-center gap-1 px-3 py-2 rounded-lg bg-gradient-gold text-ink-950 text-xs font-display font-bold disabled:opacity-50"
          >
            {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} ADD
          </button>
        </div>
        {createError && <p className="mt-1 text-xs text-error-500">{createError}</p>}
      </div>

      {/* Captions */}
      <div className="space-y-2">
        <div className="text-xs font-bold text-ink-400 uppercase tracking-wider mb-1">Copyable captions</div>
        {[caption1, caption2].map((caption, i) => (
          <div key={i} className="p-3 rounded-lg bg-ink-800/50 border border-ink-700 flex items-start justify-between gap-3">
            <p className="text-xs text-ink-300 leading-relaxed flex-1">{caption}</p>
            <button
              onClick={() => handleCopy(caption, `caption${i}`)}
              className="flex-shrink-0 flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300"
            >
              {copied === `caption${i}` ? <Check size={13} className="text-success-500" /> : <Copy size={13} />}
              {copied === `caption${i}` ? 'Copied' : 'Copy'}
            </button>
          </div>
        ))}
      </div>

      <p className="mt-4 text-xs text-ink-500">
        Every link and caption uses only verified graded results. Picks stay locked until a fan unlocks them.
        {profile?.is_creator_enabled && (
          <> Your subscription price is {formatCurrency(Number(profile.subscription_price))}/mo — you keep 80% after Stripe fees.</>
        )}
      </p>
    </div>
  );
}
