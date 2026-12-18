import { useEffect, useState } from 'react';
import { X, Loader2, Check, Sparkles, Instagram, Twitter, Coins, Percent, Wallet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { CreatorProfile } from '@/types';

const SPORT_OPTIONS = [
  { key: 'nfl', label: 'NFL' },
  { key: 'ncaa', label: 'NCAA' },
  { key: 'nba', label: 'NBA' },
  { key: 'mlb', label: 'MLB' },
  { key: 'nhl', label: 'NHL' },
];

interface Props {
  onClose: () => void;
  onSaved: (cp: CreatorProfile) => void;
}

export default function CreatorOnboardingModal({ onClose, onSaved }: Props) {
  const { profile } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [instagramUrl, setInstagramUrl] = useState('');
  const [xUrl, setXUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      const { data } = await supabase.rpc('ensure_creator_profile');
      if (data) {
        const cp = Array.isArray(data) ? data[0] : data;
        setDisplayName(cp.display_name || profile?.username || '');
        setSpecialties(cp.sports_specialties || []);
        setInstagramUrl(cp.instagram_url || '');
        setXUrl(cp.x_url || '');
      }
      setLoading(false);
    }
    load();
  }, [profile?.username]);

  function toggleSport(key: string) {
    setSpecialties((prev) =>
      prev.includes(key) ? prev.filter((s) => s !== key) : [...prev, key]
    );
  }

  async function handleSave() {
    setSaving(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('update_creator_profile', {
      p_display_name: displayName.trim(),
      p_sports_specialties: specialties,
      p_instagram_url: instagramUrl.trim(),
      p_x_url: xUrl.trim(),
    });
    if (rpcError) {
      const msg = rpcError.message || '';
      if (msg.includes('DISPLAY_NAME_INVALID')) setError('Display name must be 2-40 characters.');
      else if (msg.includes('INSTAGRAM_URL_INVALID')) setError('Instagram link must start with https://instagram.com/');
      else if (msg.includes('X_URL_INVALID')) setError('X link must start with https://x.com/');
      else setError('Could not save your creator profile. Please try again.');
      setSaving(false);
      return;
    }
    const cp = Array.isArray(data) ? data[0] : data;
    setSaving(false);
    onSaved(cp as CreatorProfile);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-ink-950/80 backdrop-blur-sm animate-fade-in" onClick={onClose}>
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-gradient-card border border-gold-400/30 shadow-2xl animate-slide-up scrollbar-thin" onClick={(e) => e.stopPropagation()}>
        <div className="p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <Sparkles size={20} className="text-gold-400" />
              <h2 className="font-display font-black text-xl text-white">BECOME A CREATOR</h2>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-ink-400 hover:text-white hover:bg-ink-800 transition-all">
              <X size={20} />
            </button>
          </div>

          {loading ? (
            <div className="py-12 text-center"><Loader2 size={24} className="animate-spin mx-auto text-gold-400" /></div>
          ) : (
            <>
              {/* How creators earn */}
              <div className="mb-6 p-4 rounded-xl bg-ink-800/60 border border-ink-700 space-y-2.5">
                <h3 className="text-xs font-bold text-gold-400 uppercase tracking-wider mb-1">How creators earn</h3>
                <div className="flex items-start gap-2.5">
                  <Coins size={15} className="text-gold-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-ink-300 leading-relaxed"><span className="text-white font-bold">$0.50 for every unlock</span> — every time a fan unlocks one of your locked picks, you earn $0.50 from the Creator Fund.</p>
                </div>
                <div className="flex items-start gap-2.5">
                  <Percent size={15} className="text-gold-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-ink-300 leading-relaxed"><span className="text-white font-bold">80% of monthly subscriptions</span> — you keep 80% of your subscription price after Stripe's processing fee. LockMart keeps 20%.</p>
                </div>
                <div className="flex items-start gap-2.5">
                  <Wallet size={15} className="text-gold-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-ink-300 leading-relaxed"><span className="text-white font-bold">Earnings accumulate</span> — your balance grows with every unlock and renewal until you request an eligible withdrawal from your wallet.</p>
                </div>
              </div>

              {/* First-week playbook (Phase 12 §3) */}
              <div className="mb-6 p-4 rounded-xl bg-ink-800/60 border border-ink-700 space-y-2.5">
                <h3 className="text-xs font-bold text-gold-400 uppercase tracking-wider mb-1">Your first week, step by step</h3>
                {[
                  'Set your monthly subscription price — you keep 80% after Stripe fees. You can change it anytime from your profile.',
                  'Open any upcoming game and lock your first pick. Choose spread, moneyline, total, or a player prop, and set a confidence unit (1\u20135).',
                  'Your pick stays locked \u2014 fans see only the game and market, never your selection, until they unlock it with a credit. You earn $0.50 per unlock.',
                  'Picks are graded automatically from verified final scores. Wins, losses, and pushes build your public record; pending picks never count as wins.',
                  'Grab your share link and captions from the Promotion Kit on your profile, and post them to your audience.',
                  'Track unlocks, subscribers, and engagement in the Creator Performance panel on your profile and the earnings breakdown in your Wallet.',
                ].map((step, i) => (
                  <div key={i} className="flex items-start gap-2.5">
                    <span className="flex-shrink-0 w-5 h-5 rounded-full bg-gradient-gold text-ink-950 text-[10px] font-display font-black flex items-center justify-center mt-0.5">{i + 1}</span>
                    <p className="text-xs text-ink-300 leading-relaxed">{step}</p>
                  </div>
                ))}
                <p className="text-[11px] text-ink-500 pt-1 border-t border-ink-700">
                  No mandatory fees and no paid creator tiers. Compensation is always $0.50 per successful pick
                  unlock plus 80% of net subscription revenue \u2014 never a guaranteed income.
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3 rounded-lg bg-error-500/10 border border-error-500/20">
                  <p className="text-sm text-error-500">{error}</p>
                </div>
              )}

              <div className="space-y-4 mb-6">
                <div>
                  <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Creator display name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={40}
                    placeholder="e.g. SharpShooter"
                    className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white focus:border-gold-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink-400 uppercase mb-2">Sports specialties</label>
                  <div className="flex flex-wrap gap-2">
                    {SPORT_OPTIONS.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => toggleSport(s.key)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                          specialties.includes(s.key)
                            ? 'bg-gradient-gold text-ink-950'
                            : 'bg-ink-800 border border-ink-700 text-ink-300 hover:text-white'
                        }`}
                      >
                        {specialties.includes(s.key) && <Check size={12} className="inline mr-1 -mt-0.5" />}
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink-400 uppercase mb-2">
                    <Instagram size={12} className="inline mr-1 -mt-0.5" /> Instagram profile link (optional)
                  </label>
                  <input
                    type="url"
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                    placeholder="https://instagram.com/yourhandle"
                    className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder:text-ink-500 text-sm focus:border-gold-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink-400 uppercase mb-2">
                    <Twitter size={12} className="inline mr-1 -mt-0.5" /> X / Twitter profile link (optional)
                  </label>
                  <input
                    type="url"
                    value={xUrl}
                    onChange={(e) => setXUrl(e.target.value)}
                    placeholder="https://x.com/yourhandle"
                    className="w-full px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-white placeholder:text-ink-500 text-sm focus:border-gold-400 focus:outline-none"
                  />
                  <p className="mt-1.5 text-xs text-ink-500">
                    Links must point to a real Instagram or X profile. Fake or impersonated profiles are removed.
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex-1 py-3 rounded-xl bg-gradient-gold text-ink-950 font-display font-bold hover:shadow-gold transition-all disabled:opacity-50"
                >
                  {saving ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'SAVE & CONTINUE'}
                </button>
                <button
                  onClick={onClose}
                  disabled={saving}
                  className="px-4 py-3 rounded-xl bg-ink-800 border border-ink-700 text-ink-300 font-semibold text-sm hover:text-white transition-all"
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
