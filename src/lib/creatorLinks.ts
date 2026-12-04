import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { CreatorShareLink } from '@/types';

function randomSlug(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  for (const n of arr) out += chars[n % chars.length];
  return out;
}

export function useCreatorLinks() {
  const [links, setLinks] = useState<CreatorShareLink[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('creator_share_links')
      .select('*')
      .order('created_at', { ascending: true });
    setLinks((data as CreatorShareLink[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function createLink(label: string): Promise<{ ok: boolean; error?: string }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = randomSlug();
      const { data, error } = await supabase
        .from('creator_share_links')
        .insert({ slug, label: label.trim() || 'Main link' })
        .select()
        .single();
      if (!error && data) {
        await load();
        return { ok: true };
      }
      if (error && error.code !== '23505') {
        return { ok: false, error: 'Could not create a link. Please try again.' };
      }
    }
    return { ok: false, error: 'Could not create a link. Please try again.' };
  }

  async function toggleLink(id: string, isActive: boolean) {
    await supabase.from('creator_share_links').update({ is_active: isActive }).eq('id', id);
    await load();
  }

  async function deleteLink(id: string) {
    await supabase.from('creator_share_links').delete().eq('id', id);
    await load();
  }

  return { links, loading, createLink, toggleLink, deleteLink, reload: load };
}

// Reads the attribution code saved before signup (localStorage is the only
// pre-session storage available on the public share page).
export function consumePendingReferral(): string | null {
  try {
    return window.localStorage.getItem('lockmart_ref');
  } catch {
    return null;
  }
}

export function storePendingReferral(code: string) {
  try {
    window.localStorage.setItem('lockmart_ref', code);
  } catch {
    // storage unavailable — attribution simply won't attach
  }
}

export async function attachReferralAfterSignup(code: string): Promise<boolean> {
  try {
    const { data } = await supabase.rpc('register_share_referral', { p_code: code });
    window.localStorage.removeItem('lockmart_ref');
    return !!data && (data as { ok: boolean }).ok === true;
  } catch {
    return false;
  }
}
