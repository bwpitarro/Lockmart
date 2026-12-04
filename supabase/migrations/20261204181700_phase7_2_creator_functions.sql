/*
# Phase 7 (2/4): Creator profile + share link + attribution functions

1. Functions
- is_admin(): reads profiles.is_admin for auth.uid().
- ensure_creator_profile(): creates the caller's creator_profiles row if missing.
- update_creator_profile(p_display_name, p_sports_specialties, p_instagram_url, p_x_url): validates display name length and social URLs (https + real hostnames only); clamps sports list to known keys.
- claim_creator_link(p_slug): resolves an active share link by slug, records a click event, returns creator identity for the public page.
- register_share_referral(p_code): attributes the caller's registration to a share link or legacy referral code; idempotent per user.
- track_creator_link_event(p_creator_id, p_event_type, p_referred_user_id, p_amount): internal event writer for webhook-side conversion attribution; callable only by service_role (admin check does not apply to service role).
2. Security
- All functions are SECURITY DEFINER with pinned search_path.
- EXECUTE: creator functions granted to authenticated; claim_creator_link also to anon (public share page resolves links); track_creator_link_event only to service_role; admin-gated functions revoked from public.
*/

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = auth.uid() AND is_admin = true
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.ensure_creator_profile()
RETURNS creator_profiles
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_profile creator_profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO v_profile FROM creator_profiles WHERE user_id = auth.uid();
  IF NOT FOUND THEN
    INSERT INTO creator_profiles (user_id, display_name)
    VALUES (auth.uid(), (SELECT username FROM profiles WHERE user_id = auth.uid()))
    RETURNING * INTO v_profile;
  END IF;
  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_creator_profile(
  p_display_name text,
  p_sports_specialties text[],
  p_instagram_url text,
  p_x_url text
)
RETURNS creator_profiles
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_profile creator_profiles;
  v_url text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  IF p_display_name IS NULL OR length(trim(p_display_name)) < 2 OR length(trim(p_display_name)) > 40 THEN
    RAISE EXCEPTION 'DISPLAY_NAME_INVALID';
  END IF;

  IF p_instagram_url IS NOT NULL AND p_instagram_url <> '' THEN
    v_url := lower(trim(p_instagram_url));
    IF v_url NOT LIKE 'https://www.instagram.com/%'
       AND v_url NOT LIKE 'https://instagram.com/%' THEN
      RAISE EXCEPTION 'INSTAGRAM_URL_INVALID';
    END IF;
  END IF;

  IF p_x_url IS NOT NULL AND p_x_url <> '' THEN
    v_url := lower(trim(p_x_url));
    IF v_url NOT LIKE 'https://x.com/%'
       AND v_url NOT LIKE 'https://www.x.com/%'
       AND v_url NOT LIKE 'https://twitter.com/%'
       AND v_url NOT LIKE 'https://www.twitter.com/%' THEN
      RAISE EXCEPTION 'X_URL_INVALID';
    END IF;
  END IF;

  UPDATE creator_profiles
  SET display_name = trim(p_display_name),
      sports_specialties = COALESCE(
        (SELECT array_agg(s) FROM unnest(COALESCE(p_sports_specialties, '{}')) AS s
          WHERE s IN ('nfl','ncaa','nba','mlb','nhl')),
        '{}'
      ),
      instagram_url = COALESCE(p_instagram_url, ''),
      x_url = COALESCE(p_x_url, ''),
      updated_at = now()
  WHERE user_id = auth.uid()
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_creator_link(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_link creator_share_links;
  v_creator_id uuid;
  v_creator_username text;
  v_display_name text;
BEGIN
  SELECT * INTO v_link FROM creator_share_links
  WHERE slug = lower(trim(p_slug)) AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LINK_NOT_FOUND';
  END IF;

  v_creator_id := v_link.creator_id;

  SELECT p.username, COALESCE(cp.display_name, '')
  INTO v_creator_username, v_display_name
  FROM profiles p
  LEFT JOIN creator_profiles cp ON cp.user_id = p.user_id
  WHERE p.user_id = v_creator_id;

  INSERT INTO creator_link_events (link_id, creator_id, event_type)
  VALUES (v_link.id, v_creator_id, 'click');

  RETURN jsonb_build_object(
    'ok', true,
    'creator_id', v_creator_id,
    'username', v_creator_username,
    'display_name', v_display_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.register_share_referral(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_link creator_share_links;
  v_existing uuid;
  v_legacy_creator uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;
  IF p_code IS NULL OR length(trim(p_code)) = 0 THEN
    RAISE EXCEPTION 'CODE_REQUIRED';
  END IF;

  SELECT id INTO v_existing
  FROM creator_link_events
  WHERE event_type = 'signup' AND referred_user_id = v_user_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already_attributed', true);
  END IF;

  SELECT * INTO v_link FROM creator_share_links
  WHERE slug = lower(trim(p_code)) AND is_active = true;
  IF FOUND THEN
    INSERT INTO creator_link_events (link_id, creator_id, event_type, referred_user_id)
    VALUES (v_link.id, v_link.creator_id, 'signup', v_user_id);
    RETURN jsonb_build_object('ok', true, 'link_id', v_link.id);
  END IF;

  SELECT user_id INTO v_legacy_creator FROM profiles WHERE referral_code = trim(p_code);
  IF v_legacy_creator IS NOT NULL AND v_legacy_creator <> v_user_id THEN
    INSERT INTO creator_link_events (link_id, creator_id, event_type, referred_user_id)
    VALUES (NULL, v_legacy_creator, 'signup', v_user_id);
    RETURN jsonb_build_object('ok', true, 'legacy', true);
  END IF;

  RETURN jsonb_build_object('ok', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.track_creator_link_event(
  p_creator_id uuid,
  p_event_type text,
  p_referred_user_id uuid,
  p_amount numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  INSERT INTO creator_link_events (creator_id, event_type, referred_user_id, amount)
  VALUES (p_creator_id, p_event_type, p_referred_user_id, p_amount);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ensure_creator_profile() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.update_creator_profile(text, text[], text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_creator_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_creator_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_creator_profile(text, text[], text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_creator_link(text) TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.register_share_referral(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_share_referral(text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.track_creator_link_event(uuid, text, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_creator_link_event(uuid, text, uuid, numeric) TO service_role;