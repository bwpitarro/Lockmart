import { useEffect, useState } from 'react';
import { X, Instagram, Twitter, Copy, Check, Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { calculateRecord, formatRecord, formatWinPct } from '@/lib/utils';
import type { Pick, Game } from '@/types';
import Logo from './Logo';

interface ShareModalProps {
  pick: Pick;
  game: Game;
  onClose: () => void;
}

export default function ShareModal({ pick, game, onClose }: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [record, setRecord] = useState<{ wins: number; losses: number; pushes: number; total: number; winPercentage: number } | null>(null);
  const shareUrl = `${window.location.origin}/pick/${pick.id}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('picks').select('*').eq('user_id', pick.user_id);
      if (!cancelled && data) setRecord(calculateRecord(data as Pick[]));
    })();
    return () => { cancelled = true; };
  }, [pick.user_id]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const el = document.createElement('textarea');
      el.value = shareUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function openShare(platform: 'instagram' | 'twitter') {
    const text = encodeURIComponent(`Check out my locked pick: ${pick.away_team} vs ${pick.home_team} — only on LockMart`);
    if (platform === 'twitter') {
      window.open(`https://twitter.com/intent/tweet?text=${text}&url=${encodeURIComponent(shareUrl)}`, '_blank', 'noopener,noreferrer');
    } else {
      // Instagram has no web share intent — open the app site and copy the link
      handleCopy();
      window.open('https://www.instagram.com/', '_blank', 'noopener,noreferrer');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-ink-900 border border-ink-700 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-ink-700">
          <h2 className="font-display font-black text-xl text-white">SHARE YOUR LOCK</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-white">
            <X size={22} />
          </button>
        </div>

        {/* Promotional Graphic */}
        <div className="p-6">
          <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-ink-950 via-ink-900 to-ink-950 border-2 border-gold-400/20 aspect-[4/5] max-w-sm mx-auto">
            {/* Decorative elements */}
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-gold" />
            <div className="absolute bottom-0 left-0 w-full h-1 bg-gradient-gold" />
            <div className="absolute top-4 right-4 opacity-10">
              <svg viewBox="0 0 48 48" className="w-16 h-16">
                <defs>
                  <linearGradient id="goldGradShare" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#f0cc4c" />
                    <stop offset="100%" stopColor="#d4a017" />
                  </linearGradient>
                </defs>
                <path d="M24 4 L42 12 L42 28 Q42 38 24 44 Q6 38 6 28 L6 12 Z" fill="none" stroke="url(#goldGradShare)" strokeWidth="2.5" />
                <path d="M16 20 L24 14 L32 20 L32 30 L24 36 L16 30 Z" fill="url(#goldGradShare)" opacity="0.9" />
              </svg>
            </div>

            <div className="relative z-10 p-6 flex flex-col h-full">
              {/* LockMart logo */}
              <div className="text-center mb-4">
                <span className="font-display font-black text-2xl text-white">
                  LOCK<span className="text-gradient-gold">MART</span>
                </span>
              </div>

              {/* Locked Pick badge */}
              <div className="flex justify-center mb-4">
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gold-400/10 border border-gold-400/30">
                  <Lock size={16} className="text-gold-400" />
                  <span className="font-display font-black text-sm text-gold-400 tracking-widest">LOCKED PICK</span>
                </div>
              </div>

              {/* Sport tag */}
              <div className="text-center mb-3">
                <span className="px-3 py-1 rounded-md bg-gold-400/10 text-gold-400 text-xs font-bold tracking-wider">
                  {pick.sport_name}
                </span>
              </div>

              {/* Matchup */}
              <div className="text-center mb-4">
                <div className="font-display font-black text-2xl text-white leading-tight">
                  {pick.away_team.toUpperCase()}
                </div>
                <div className="text-ink-500 text-sm my-1 font-bold">VS</div>
                <div className="font-display font-black text-2xl text-white leading-tight">
                  {pick.home_team.toUpperCase()}
                </div>
              </div>

              {/* Game info */}
              <div className="text-center text-sm text-ink-400 mb-4">
                {new Date(game.game_date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                {' — '}
                {game.game_time}
              </div>

              {/* Divider */}
              <div className="border-t border-ink-700 my-2" />

              {/* Handicapper info */}
              <div className="text-center mb-4">
                <div className="flex items-center justify-center gap-2 mb-1">
                  <span className="font-display font-bold text-lg text-white">@{pick.username}</span>
                  <span className="text-gold-400 text-sm">✓</span>
                </div>
                <div className="flex items-center justify-center gap-4 text-sm">
                  <span className="text-white font-bold">Record: {record ? formatRecord(record) : '—'}</span>
                  <span className="text-gold-400 font-bold">Win%: {record ? formatWinPct(record.winPercentage) : '—'}</span>
                </div>
              </div>

              {/* CTA */}
              <div className="mt-auto">
                <div className="rounded-xl bg-gradient-gold p-4 text-center">
                  <div className="font-display font-black text-ink-950 text-lg leading-tight">
                    WANT THE PICK?
                  </div>
                  <div className="font-display font-bold text-ink-950 text-sm mt-1">
                    JOIN LOCKMART & UNLOCK IT
                  </div>
                </div>
                <div className="text-center mt-3">
                  <span className="font-display font-black text-gold-400 text-sm tracking-widest">LOCKMART.COM</span>
                </div>
              </div>
            </div>
          </div>

          {/* Share URL */}
          <div className="mt-6 mb-4">
            <div className="flex items-center gap-2 p-3 rounded-xl bg-ink-800 border border-ink-700">
              <span className="text-sm text-ink-400 font-mono flex-1 truncate">{shareUrl}</span>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-ink-700 text-white text-sm font-semibold hover:bg-ink-600 transition-colors"
              >
                {copied ? <Check size={16} className="text-success-500" /> : <Copy size={16} />}
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Share buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => openShare('instagram')} className="flex items-center justify-center gap-2 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white font-semibold hover:border-gold-400/30 transition-all">
              <Instagram size={20} className="text-gold-400" />
              Instagram
            </button>
            <button onClick={() => openShare('twitter')} className="flex items-center justify-center gap-2 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white font-semibold hover:border-gold-400/30 transition-all">
              <Twitter size={20} className="text-gold-400" />
              X / Twitter
            </button>
          </div>

          <p className="mt-4 text-center text-xs text-ink-500">
            The promotional graphic never reveals your actual selection. Only your pick matchup and record are shown.
          </p>
        </div>
      </div>
    </div>
  );
}
