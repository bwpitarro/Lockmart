import { useEffect, useState } from 'react';
import { LifeBuoy, Loader2, RefreshCw, CheckCircle2, Clock, MessageSquareReply } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface SupportTicket {
  id: string;
  user_id: string;
  username: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  status: string;
  admin_response: string | null;
  created_at: string;
  updated_at: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  payment_issue: 'Payment issue',
  account_restriction: 'Account / state restriction',
  creator_payout: 'Creator payout',
  technical: 'Technical',
  other: 'Other',
};

export default function AdminSupportQueue() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [replyId, setReplyId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [actionError, setActionError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    const { data: allData, error: rpcError } = await supabase.rpc('get_admin_support_requests');
    if (rpcError) {
      setError('Could not load support requests. Admin access required.');
      setTickets([]);
    } else {
      const all = (allData as SupportTicket[]) || [];
      setTickets(filter === 'open' ? all.filter((t) => t.status !== 'resolved') : all);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [filter]);

  async function act(requestId: string, action: 'mark_in_progress' | 'resolve', response?: string) {
    setBusyId(requestId);
    setActionError('');
    const { error: rpcError } = await supabase.rpc('admin_support_actions', {
      p_request_id: requestId,
      p_action: action,
      p_response: response ?? null,
    });
    setBusyId(null);
    if (rpcError) {
      if (rpcError.message.includes('RESPONSE_REQUIRED')) setActionError('A reply of at least 3 characters is required to resolve.');
      else if (rpcError.message.includes('NOT_AUTHORIZED')) setActionError('Admin access required.');
      else setActionError('The action failed. Please refresh and try again.');
      return;
    }
    setReplyId(null);
    setReplyText('');
    load();
  }

  if (loading && tickets.length === 0) {
    return <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <LifeBuoy size={18} className="text-gold-400" />
          <h2 className="font-display font-black text-xl text-white">SUPPORT REQUESTS</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setFilter(filter === 'open' ? 'all' : 'open')}
            className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all"
          >
            {filter === 'open' ? 'SHOW RESOLVED TOO' : 'SHOW OPEN ONLY'}
          </button>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{error}</p>
        </div>
      )}
      {actionError && (
        <div className="p-4 rounded-xl bg-error-500/10 border border-error-500/20">
          <p className="text-sm text-error-500">{actionError}</p>
        </div>
      )}

      {tickets.length === 0 && !error && (
        <div className="p-6 rounded-xl bg-gradient-card border border-ink-700 text-center">
          <p className="text-ink-400">No {filter === 'open' ? 'open ' : ''}support requests.</p>
        </div>
      )}

      <div className="space-y-3">
        {tickets.map((t) => (
          <div key={t.id} className="p-4 rounded-xl bg-gradient-card border border-ink-700">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display font-bold text-white text-sm">@{t.username}</span>
                  <span className="text-xs text-ink-400">{CATEGORY_LABELS[t.category] || t.category}</span>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                    t.status === 'resolved' ? 'bg-success-500/20 text-success-500'
                    : t.status === 'in_progress' ? 'bg-warning-500/20 text-warning-500'
                    : 'bg-gold-400/20 text-gold-400'
                  }`}>
                    {t.status === 'in_progress' ? 'IN PROGRESS' : t.status.toUpperCase()}
                  </span>
                </div>
                <p className="text-sm text-white font-semibold mt-1">{t.subject}</p>
                <p className="text-xs text-ink-500">{t.email} · {new Date(t.created_at).toLocaleString()}</p>
              </div>
              <div className="flex gap-2 flex-shrink-0">
                {t.status === 'open' && (
                  <button
                    onClick={() => act(t.id, 'mark_in_progress')}
                    disabled={busyId === t.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white transition-all disabled:opacity-50"
                  >
                    <Clock size={12} /> START
                  </button>
                )}
                {t.status !== 'resolved' && (
                  <button
                    onClick={() => { setReplyId(replyId === t.id ? null : t.id); setReplyText(''); setActionError(''); }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-gold text-ink-950 text-xs font-bold transition-all disabled:opacity-50"
                    disabled={busyId === t.id}
                  >
                    <MessageSquareReply size={12} /> RESOLVE
                  </button>
                )}
              </div>
            </div>
            <p className="text-sm text-ink-300 whitespace-pre-wrap">{t.message}</p>

            {t.admin_response && (
              <p className="text-xs text-ink-300 mt-2 p-2 rounded-lg bg-ink-900/60 border border-ink-700">
                <span className="text-gold-400 font-semibold">Your reply:</span> {t.admin_response}
              </p>
            )}

            {replyId === t.id && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="Reply to the user (they'll see this on their Help page)..."
                  className="w-full px-3 py-2 rounded-lg bg-ink-800 border border-ink-700 text-white placeholder-ink-500 text-sm focus:outline-none focus:border-gold-400/50 resize-none"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => act(t.id, 'resolve', replyText)}
                    disabled={busyId === t.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-gold text-ink-950 text-xs font-bold disabled:opacity-50"
                  >
                    {busyId === t.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} SEND & RESOLVE
                  </button>
                  <button
                    onClick={() => { setReplyId(null); setReplyText(''); }}
                    className="px-3 py-1.5 rounded-lg bg-ink-800 border border-ink-700 text-ink-300 text-xs font-semibold hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
