/*
# Phase 7 (1/4): Growth tables

1. New Tables
- creator_profiles: per-creator public profile (display_name, sports_specialties, instagram_url, x_url, creator_since).
- creator_share_links: per-creator trackable links (unique slug, label, is_active).
- creator_link_events: privacy-conscious attribution events (click/signup/first_purchase/subscription). No IP or user-agent stored.
- notifications: in-app notifications, owner-scoped.
- notification_preferences: per-user notification toggles.
- promo_content: admin-managed promotional content blocks.
2. Security
- RLS enabled on all six tables.
- creator_profiles: public read only when owner is an active creator; owner CRUD otherwise.
- creator_share_links: owner-only CRUD (no public table read).
- creator_link_events: no client access at all (RPC-only writes).
- notifications / notification_preferences: owner-only.
- promo_content: public read of active rows only.
3. Notes
- Unique indexes dedupe conversion attribution per (creator, event, referred user) and unique clicks per visitor hash.
*/

CREATE TABLE IF NOT EXISTS creator_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  sports_specialties text[] NOT NULL DEFAULT '{}',
  instagram_url text NOT NULL DEFAULT '',
  x_url text NOT NULL DEFAULT '',
  creator_since timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creator_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT 'Main link',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creator_link_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('click','signup','first_purchase','subscription')),
  link_id uuid REFERENCES creator_share_links(id) ON DELETE SET NULL,
  referred_user_id uuid,
  amount numeric,
  visitor_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link_path text NOT NULL DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  notify_unlocks boolean NOT NULL DEFAULT true,
  notify_subscribers boolean NOT NULL DEFAULT true,
  notify_renewals boolean NOT NULL DEFAULT true,
  notify_cancellations boolean NOT NULL DEFAULT true,
  notify_earnings boolean NOT NULL DEFAULT true,
  notify_weekly_summary boolean NOT NULL DEFAULT true,
  notify_milestones boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS promo_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  cta_label text NOT NULL DEFAULT '',
  cta_path text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE UNIQUE INDEX IF NOT EXISTS creator_link_events_conversion_dedupe
  ON creator_link_events (creator_id, event_type, COALESCE(referred_user_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE event_type IN ('signup','first_purchase','subscription');

CREATE UNIQUE INDEX IF NOT EXISTS creator_link_events_click_dedupe
  ON creator_link_events (link_id, visitor_hash)
  WHERE visitor_hash IS NOT NULL AND event_type = 'click';

CREATE INDEX IF NOT EXISTS creator_link_events_creator_idx ON creator_link_events (creator_id, created_at);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS creator_share_links_creator_idx ON creator_share_links (creator_id);

ALTER TABLE creator_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_link_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE promo_content ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creator_profiles_select_public" ON creator_profiles;
CREATE POLICY "creator_profiles_select_public" ON creator_profiles FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles p
    WHERE p.user_id = creator_profiles.user_id
      AND p.is_creator_enabled = true
  )
);

DROP POLICY IF EXISTS "creator_profiles_select_own" ON creator_profiles;
CREATE POLICY "creator_profiles_select_own" ON creator_profiles FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "creator_profiles_insert_own" ON creator_profiles;
CREATE POLICY "creator_profiles_insert_own" ON creator_profiles FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "creator_profiles_update_own" ON creator_profiles;
CREATE POLICY "creator_profiles_update_own" ON creator_profiles FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "creator_profiles_delete_own" ON creator_profiles;
CREATE POLICY "creator_profiles_delete_own" ON creator_profiles FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "creator_share_links_select_own" ON creator_share_links;
CREATE POLICY "creator_share_links_select_own" ON creator_share_links FOR SELECT
TO authenticated
USING (auth.uid() = creator_id);

DROP POLICY IF EXISTS "creator_share_links_insert_own" ON creator_share_links;
CREATE POLICY "creator_share_links_insert_own" ON creator_share_links FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = creator_id);

DROP POLICY IF EXISTS "creator_share_links_update_own" ON creator_share_links;
CREATE POLICY "creator_share_links_update_own" ON creator_share_links FOR UPDATE
TO authenticated
USING (auth.uid() = creator_id)
WITH CHECK (auth.uid() = creator_id);

DROP POLICY IF EXISTS "creator_share_links_delete_own" ON creator_share_links;
CREATE POLICY "creator_share_links_delete_own" ON creator_share_links FOR DELETE
TO authenticated
USING (auth.uid() = creator_id);

DROP POLICY IF EXISTS "notifications_select_own" ON notifications;
CREATE POLICY "notifications_select_own" ON notifications FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notifications_update_own" ON notifications;
CREATE POLICY "notifications_update_own" ON notifications FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "notifications_delete_own" ON notifications;
CREATE POLICY "notifications_delete_own" ON notifications FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notification_prefs_select_own" ON notification_preferences;
CREATE POLICY "notification_prefs_select_own" ON notification_preferences FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notification_prefs_update_own" ON notification_preferences;
CREATE POLICY "notification_prefs_update_own" ON notification_preferences FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "promo_content_select_public" ON promo_content;
CREATE POLICY "promo_content_select_public" ON promo_content FOR SELECT
TO anon, authenticated
USING (is_active = true);

REVOKE ALL ON creator_link_events FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON creator_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON creator_share_links TO authenticated;
GRANT SELECT ON promo_content TO anon, authenticated;
GRANT SELECT, UPDATE ON notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON notification_preferences TO authenticated;