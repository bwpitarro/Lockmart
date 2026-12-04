/*
# Phase 7 (5/5): Notification triggers + grant cleanup

1. Grant cleanup
- Anon write grants revoked on notifications, notification_preferences, creator_profiles, creator_share_links, promo_content (writes happen owner-side as authenticated, or via RPC). Anon keeps SELECT only where policies expose public data (creator_profiles, promo_content).
2. Notification triggers (real events only)
- On new unlocked_picks row: notify the pick's creator ("X unlocked your pick") if they have notify_unlocks on. Parlay unlocks notify the parlay owner.
- On new creator_subscriptions row: notify the creator ("X subscribed to you") if notify_subscribers is on.
- On subscription cancel (canceled_at set): notify the creator if notify_cancellations is on.
- On new creator_earnings row: notify the creator if notify_earnings is on.
- All inserts run as SECURITY DEFINER functions with search_path pinned; they check the recipient's notification_preferences and skip when the preference is off or the row is self-triggered.
3. Privacy
- Notification bodies use only public display names; no emails, no amounts beyond what the recipient already knows.
*/

REVOKE INSERT, UPDATE, DELETE ON notifications FROM anon;
REVOKE INSERT, UPDATE, DELETE ON notification_preferences FROM anon;
REVOKE INSERT, UPDATE, DELETE ON creator_profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE ON creator_share_links FROM anon;
REVOKE INSERT, UPDATE, DELETE ON promo_content FROM anon;

CREATE OR REPLACE FUNCTION public.create_notification(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_link_path text,
  p_pref_column text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_allowed boolean;
BEGIN
  IF p_user_id IS NULL THEN RETURN; END IF;

  SELECT CASE p_pref_column
    WHEN 'notify_unlocks' THEN notify_unlocks
    WHEN 'notify_subscribers' THEN notify_subscribers
    WHEN 'notify_renewals' THEN notify_renewals
    WHEN 'notify_cancellations' THEN notify_cancellations
    WHEN 'notify_earnings' THEN notify_earnings
    WHEN 'notify_weekly_summary' THEN notify_weekly_summary
    WHEN 'notify_milestones' THEN notify_milestones
    ELSE true
  END
  INTO v_allowed
  FROM notification_preferences WHERE user_id = p_user_id;

  IF v_allowed IS NULL OR v_allowed THEN
    INSERT INTO notifications (user_id, type, title, body, link_path)
    VALUES (p_user_id, p_type, p_title, COALESCE(p_body,''), COALESCE(p_link_path,''));
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_notification(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_on_unlock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_creator_id uuid;
  v_username text;
BEGIN
  SELECT user_id INTO v_creator_id FROM picks WHERE id = NEW.pick_id;
  IF v_creator_id IS NULL OR v_creator_id = NEW.user_id THEN RETURN NEW; END IF;
  SELECT username INTO v_username FROM profiles WHERE user_id = NEW.user_id;
  PERFORM public.create_notification(
    v_creator_id, 'unlock',
    'Pick unlocked',
    COALESCE(v_username, 'Someone') || ' unlocked your pick',
    '/my-picks', 'notify_unlocks'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_on_parlay_unlock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_creator_id uuid;
  v_username text;
BEGIN
  SELECT user_id INTO v_creator_id FROM parlays WHERE id = NEW.parlay_id;
  IF v_creator_id IS NULL OR v_creator_id = NEW.user_id THEN RETURN NEW; END IF;
  SELECT username INTO v_username FROM profiles WHERE user_id = NEW.user_id;
  PERFORM public.create_notification(
    v_creator_id, 'unlock',
    'Parlay unlocked',
    COALESCE(v_username, 'Someone') || ' unlocked your parlay',
    '/my-parlays', 'notify_unlocks'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_on_subscribe()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_username text;
BEGIN
  IF NEW.creator_id IS NULL OR NEW.creator_id = NEW.subscriber_id THEN RETURN NEW; END IF;
  SELECT username INTO v_username FROM profiles WHERE user_id = NEW.subscriber_id;
  PERFORM public.create_notification(
    NEW.creator_id, 'subscriber',
    'New subscriber',
    COALESCE(v_username, 'Someone') || ' subscribed to your picks',
    '/subscriptions', 'notify_subscribers'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_on_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_username text;
BEGIN
  IF NEW.canceled_at IS NULL THEN RETURN NEW; END IF;
  IF OLD.canceled_at IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.creator_id IS NULL OR NEW.creator_id = NEW.subscriber_id THEN RETURN NEW; END IF;
  SELECT username INTO v_username FROM profiles WHERE user_id = NEW.subscriber_id;
  PERFORM public.create_notification(
    NEW.creator_id, 'cancellation',
    'Subscription canceled',
    COALESCE(v_username, 'Someone') || ' canceled their subscription',
    '/subscriptions', 'notify_cancellations'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_on_earning()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  PERFORM public.create_notification(
    NEW.user_id, 'earning',
    'New creator earnings',
    'You earned $' || to_char(NEW.earnings, 'FM0.00') || ' from pick unlocks',
    '/wallet', 'notify_earnings'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_unlock ON unlocked_picks;
CREATE TRIGGER trg_notify_unlock AFTER INSERT ON unlocked_picks
FOR EACH ROW WHEN (NEW.pick_id IS NOT NULL) EXECUTE FUNCTION public.notify_on_unlock();

DROP TRIGGER IF EXISTS trg_notify_parlay_unlock ON unlocked_picks;
CREATE TRIGGER trg_notify_parlay_unlock AFTER INSERT ON unlocked_picks
FOR EACH ROW WHEN (NEW.parlay_id IS NOT NULL) EXECUTE FUNCTION public.notify_on_parlay_unlock();

DROP TRIGGER IF EXISTS trg_notify_subscribe ON creator_subscriptions;
CREATE TRIGGER trg_notify_subscribe AFTER INSERT ON creator_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.notify_on_subscribe();

DROP TRIGGER IF EXISTS trg_notify_cancel ON creator_subscriptions;
CREATE TRIGGER trg_notify_cancel AFTER UPDATE ON creator_subscriptions
FOR EACH ROW WHEN (NEW.canceled_at IS DISTINCT FROM OLD.canceled_at) EXECUTE FUNCTION public.notify_on_cancel();

DROP TRIGGER IF EXISTS trg_notify_earning ON creator_earnings;
CREATE TRIGGER trg_notify_earning AFTER INSERT ON creator_earnings
FOR EACH ROW EXECUTE FUNCTION public.notify_on_earning();