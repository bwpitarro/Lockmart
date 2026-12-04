import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { NotificationRow } from '@/types';

export default function NotificationBell() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20);
    setRows((data as NotificationRow[]) || []);
    setLoading(false);
    setLoaded(true);
  }, [session]);

  useEffect(() => {
    if (!session) return;
    load();
    const channel = supabase
      .channel('notifications-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${session.user.id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session, load]);

  if (!session) return null;

  const unread = rows.filter((r) => !r.is_read).length;

  async function markAllRead() {
    const unreadIds = rows.filter((r) => !r.is_read).map((r) => r.id);
    if (unreadIds.length === 0) return;
    await supabase.from('notifications').update({ is_read: true }).in('id', unreadIds);
    setRows((prev) => prev.map((r) => ({ ...r, is_read: true })));
  }

  return (
    <div className="relative">
      <button
        onClick={() => { setOpen((v) => !v); if (!loaded) load(); }}
        className="relative p-2 rounded-lg text-ink-300 hover:text-white hover:bg-ink-800 transition-all"
        title="Notifications"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-gold-400 text-ink-950 text-[10px] font-black flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-2 w-80 max-w-[90vw] z-40 rounded-xl bg-ink-900 border border-ink-700 shadow-2xl overflow-hidden animate-fade-in">
            <div className="px-4 py-3 border-b border-ink-700 flex items-center justify-between">
              <span className="font-display font-bold text-sm text-white">NOTIFICATIONS</span>
              {unread > 0 && (
                <button onClick={markAllRead} className="text-xs font-semibold text-gold-400 hover:text-gold-300">
                  Mark all read
                </button>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto scrollbar-thin">
              {loading && !loaded ? (
                <div className="py-8 text-center"><Loader2 size={18} className="animate-spin mx-auto text-ink-400" /></div>
              ) : rows.length === 0 ? (
                <div className="py-8 text-center text-sm text-ink-500">Nothing yet. Unlock, subscribe, and earn to see activity here.</div>
              ) : (
                rows.map((n) => {
                  const inner = (
                    <div className={`px-4 py-3 border-b border-ink-800 last:border-0 hover:bg-ink-800/50 transition-colors ${n.is_read ? '' : 'bg-gold-400/5'}`}>
                      <div className="flex items-start gap-2">
                        {!n.is_read && <span className="w-1.5 h-1.5 rounded-full bg-gold-400 mt-1.5 flex-shrink-0" />}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white">{n.title}</div>
                          {n.body && <div className="text-xs text-ink-400 mt-0.5">{n.body}</div>}
                          <div className="text-[10px] text-ink-500 mt-1">
                            {new Date(n.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                  return n.link_path ? (
                    <Link key={n.id} to={n.link_path} onClick={() => setOpen(false)}>{inner}</Link>
                  ) : (
                    <div key={n.id}>{inner}</div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
