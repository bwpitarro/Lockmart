import { useEffect, useState } from 'react';
import { LifeBuoy, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

const CATEGORIES = [
  { value: 'payment_issue', label: 'Payment issue' },
  { value: 'account_restriction', label: 'Account or state restriction' },
  { value: 'creator_payout', label: 'Creator payout / earnings' },
  { value: 'technical', label: 'Technical problem' },
  { value: 'other', label: 'Something else' },
];

interface TicketRow {
  id: string;
  category: string;
  subject: string;
  status: string;
  admin_response: string | null;
  created_at: string;
}

function categoryLabel(value: string): string {
  return CATEGORIES.find((c) => c.value === value)?.label || value;
}

export default function SupportSection() {
  const { profile } = useAuth();
  const [category, setCategory] = useState('other');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [tickets, setTickets] = useState<TicketRow[] | null>(null);

  async function loadTickets() {
    const { data } = await supabase
      .from('support_requests')
      .select('id, category, subject, status, admin_response, created_at')
      .order('created_at', { ascending: false })
      .limit(10);
    setTickets((data as TicketRow[]) || []);
  }

  useEffect(() => {
    loadTickets();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (subject.trim().length < 3 || message.trim().length < 3) {
      setError('Please add a short subject and describe the problem.');
      return;
    }
    setSubmitting(true);
    setError('');
    const { error: insertError } = await supabase.from('support_requests').insert({
      username: profile.username,
      email: profile.email || '',
      category,
      subject: subject.trim().slice(0, 200),
      message: message.trim().slice(0, 5000),
    });
    setSubmitting(false);
    if (insertError) {
      setError('Could not send your request. Please try again.');
      return;
    }
    setSubmitted(true);
    setSubject('');
    setMessage('');
    loadTickets();
  }

  return (
    <div className="p-5 rounded-2xl bg-gradient-card border border-gold-400/20 mb-6">
      <div className="flex items-center gap-2 mb-1">
        <LifeBuoy size={18} className="text-gold-400" />
        <h2 className="font-display font-bold text-white">CONTACT SUPPORT</h2>
      </div>
      <p className="text-sm text-ink-400 mb-4">
        Send a request straight to the LockMart team. We review every submission and reply to your account email.
      </p>

      {submitted && (
        <div className="mb-4 p-3 rounded-xl bg-success-500/10 border border-success-500/20 flex items-start gap-2">
          <CheckCircle2 size={18} className="text-success-500 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-success-500">Your request was sent. You can track its status below.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-ink-400 uppercase tracking-wider mb-1.5">What is it about?</label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setCategory(c.value)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold text-left transition-all border ${
                  category === c.value
                    ? 'bg-gold-400/10 border-gold-400/50 text-gold-400'
                    : 'bg-ink-800 border-ink-700 text-ink-300 hover:text-white'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (e.g. Charge shows twice)"
          maxLength={200}
          className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 text-sm focus:outline-none focus:border-gold-400/50"
        />
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe what happened. Include any amounts or dates if it's a payment issue."
          rows={4}
          maxLength={5000}
          className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder-ink-500 text-sm focus:outline-none focus:border-gold-400/50 resize-none"
        />
        {error && (
          <p className="text-sm text-error-500 flex items-center gap-1.5"><AlertCircle size={14} /> {error}</p>
        )}
        <button
          type="submit"
          disabled={submitting || !profile}
          className="px-5 py-2.5 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold text-sm hover:shadow-gold transition-all disabled:opacity-50 flex items-center gap-2"
        >
          {submitting ? <><Loader2 size={15} className="animate-spin" /> SENDING...</> : 'SEND REQUEST'}
        </button>
      </form>

      {tickets && tickets.length > 0 && (
        <div className="mt-5 pt-4 border-t border-ink-700">
          <h3 className="text-xs font-semibold text-ink-400 uppercase tracking-wider mb-2">YOUR PAST REQUESTS</h3>
          <div className="space-y-2">
            {tickets.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-ink-800/60 border border-ink-700">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-white font-semibold truncate">{t.subject}</span>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded flex-shrink-0 ${
                    t.status === 'resolved' ? 'bg-success-500/20 text-success-500'
                    : t.status === 'in_progress' ? 'bg-warning-500/20 text-warning-500'
                    : 'bg-ink-700 text-ink-300'
                  }`}>
                    {t.status === 'in_progress' ? 'IN PROGRESS' : t.status.toUpperCase()}
                  </span>
                </div>
                <p className="text-xs text-ink-400 mt-0.5">{categoryLabel(t.category)}</p>
                {t.admin_response && (
                  <p className="text-xs text-ink-300 mt-1.5 p-2 rounded-lg bg-ink-900/60 border border-ink-700">
                    <span className="text-gold-400 font-semibold">Team:</span> {t.admin_response}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

