BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_profile_email_change_domain()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
  candidate TEXT;
BEGIN
  FOREACH candidate IN ARRAY ARRAY[
    CASE WHEN NEW.email IS DISTINCT FROM OLD.email THEN NEW.email END,
    CASE WHEN NEW.email_change IS DISTINCT FROM OLD.email_change THEN NEW.email_change END
  ] LOOP
    IF NULLIF(candidate, '') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.allowed_signup_domains
      WHERE enabled IS TRUE AND lower(domain) = lower(split_part(btrim(candidate), '@', 2))
    ) THEN
      RAISE EXCEPTION 'Email changes require an approved university email domain.'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_profile_email_change_domain ON auth.users;
CREATE TRIGGER enforce_profile_email_change_domain
  BEFORE UPDATE OF email, email_change ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_email_change_domain();

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', FALSE, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Authenticated users can read current avatars" ON storage.objects;
CREATE POLICY "Authenticated users can read current avatars"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'avatars' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = CASE WHEN split_part(objects.name, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        THEN split_part(objects.name, '/', 1)::UUID END
        AND right(p.avatar_url, length('/storage/v1/object/authenticated/avatars/' || objects.name))
          = '/storage/v1/object/authenticated/avatars/' || objects.name
    )
  );

-- Delete the bytes through the Storage API after a grace period for in-flight uploads.
CREATE OR REPLACE FUNCTION public.profile_avatar_cleanup_candidates()
RETURNS TABLE(object_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT o.name FROM storage.objects o
  WHERE o.bucket_id = 'avatars' AND o.created_at < now() - interval '1 hour'
    AND o.name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$'
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = CASE WHEN split_part(o.name, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        THEN split_part(o.name, '/', 1)::UUID END
        AND right(p.avatar_url, length('/storage/v1/object/authenticated/avatars/' || o.name))
          = '/storage/v1/object/authenticated/avatars/' || o.name
    )
  ORDER BY o.created_at, o.name LIMIT 100;
$$;

REVOKE ALL ON FUNCTION public.profile_avatar_cleanup_candidates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_avatar_cleanup_candidates() TO service_role;

CREATE OR REPLACE FUNCTION public.save_profile_avatar(
  p_user_id UUID, p_previous_url TEXT, p_avatar_url TEXT
)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.profiles SET avatar_url = p_avatar_url, updated_at = clock_timestamp()
  WHERE id = p_user_id AND is_banned IS NOT TRUE
    AND avatar_url IS NOT DISTINCT FROM p_previous_url;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.save_profile_avatar(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_profile_avatar(UUID, TEXT, TEXT) TO service_role;

DO $$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL
     AND to_regclass('vault.decrypted_secrets') IS NOT NULL
     AND to_regnamespace('net') IS NOT NULL THEN
    PERFORM cron.schedule('profile-avatar-cleanup', '17 * * * *', $job$
      SELECT net.http_post(
        url := 'https://avxzgaozbfeqttmhmlld.supabase.co/functions/v1/profile-avatar',
        headers := jsonb_build_object('apikey', secret.decrypted_secret),
        timeout_milliseconds := 20000
      )
      FROM vault.decrypted_secrets secret
      WHERE secret.name = 'wechat_sync_secret_key'
      LIMIT 1;
    $job$);
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
