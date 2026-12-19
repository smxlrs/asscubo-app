BEGIN;

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('feedback-attachments', 'feedback-attachments', FALSE, 20971520,
  ARRAY['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/bmp','image/tiff',
        'video/mp4','video/quicktime','video/webm','video/x-m4v','video/x-msvideo','video/3gpp'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Authenticated users can upload to covers" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated upload to covers" ON storage.objects;
DROP POLICY IF EXISTS "Authorized admins can upload covers" ON storage.objects;
CREATE POLICY "Authorized admins can upload covers" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'covers' AND name NOT LIKE 'feedback-%'
  AND (public.has_admin_permission('articles.manage') OR public.has_admin_permission('notifications.publish')
    OR public.has_admin_permission('notifications.manage')));

DROP POLICY IF EXISTS "Allow public select from covers" ON storage.objects;
DROP POLICY IF EXISTS "Authorized admins can select covers" ON storage.objects;
CREATE POLICY "Authorized admins can select covers" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'covers' AND name NOT LIKE 'feedback-%'
  AND (public.has_admin_permission('articles.manage') OR public.has_admin_permission('notifications.publish')
    OR public.has_admin_permission('notifications.manage')));

-- Existing media values are either a plain URL or a JSON array with URL fields.
CREATE OR REPLACE FUNCTION public.feedback_media_urls(p_media TEXT)
RETURNS SETOF TEXT LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public AS $$
DECLARE value JSONB; entry JSONB;
BEGIN
  IF p_media IS NULL OR btrim(p_media) = '' THEN RETURN; END IF;
  BEGIN
    value := p_media::JSONB;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN NEXT btrim(p_media);
    RETURN;
  END;
  FOR entry IN SELECT jsonb_array_elements(CASE WHEN jsonb_typeof(value) = 'array' THEN value ELSE jsonb_build_array(value) END)
  LOOP
    IF jsonb_typeof(entry) = 'string' THEN RETURN NEXT entry #>> '{}';
    ELSIF jsonb_typeof(entry) = 'object' AND jsonb_typeof(entry->'url') = 'string' THEN RETURN NEXT entry->>'url';
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_read_feedback_attachment(p_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles caller WHERE caller.id = auth.uid() AND caller.is_banned IS NOT TRUE
  ) AND EXISTS (
    SELECT 1 FROM public.feedbacks f
    WHERE (f.user_id = auth.uid() OR public.has_admin_permission('feedback.manage'))
      AND EXISTS (SELECT 1 FROM public.feedback_media_urls(f.media_url) AS u(url)
        WHERE u.url = 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/authenticated/feedback-attachments/' || p_name)
  );
$$;
REVOKE ALL ON FUNCTION public.can_read_feedback_attachment(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_feedback_attachment(TEXT) TO authenticated;

DROP POLICY IF EXISTS "Read own or managed feedback attachments" ON storage.objects;
CREATE POLICY "Read own or managed feedback attachments" ON storage.objects
FOR SELECT TO authenticated USING (bucket_id = 'feedback-attachments' AND public.can_read_feedback_attachment(name));

CREATE OR REPLACE FUNCTION public.validate_feedback_attachment_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE attachment TEXT; object_path TEXT;
  prefix CONSTANT TEXT := 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/authenticated/feedback-attachments/';
BEGIN
  IF NEW.media_url IS NULL THEN RETURN NEW; END IF;
  IF (SELECT count(*) FROM public.feedback_media_urls(NEW.media_url)) NOT BETWEEN 1 AND 4 THEN
    RAISE EXCEPTION 'Invalid feedback attachments' USING ERRCODE = '23514';
  END IF;
  FOR attachment IN SELECT public.feedback_media_urls(NEW.media_url) LOOP
    object_path := substring(attachment FROM length(prefix) + 1);
    IF NEW.user_id IS NULL OR left(attachment, length(prefix)) <> prefix
      OR split_part(object_path, '/', 1) <> NEW.user_id::TEXT
      OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'feedback-attachments' AND name = object_path)
    THEN RAISE EXCEPTION 'Invalid feedback attachment' USING ERRCODE = '23514'; END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS validate_feedback_attachment_insert ON public.feedbacks;
CREATE TRIGGER validate_feedback_attachment_insert BEFORE INSERT ON public.feedbacks
FOR EACH ROW EXECUTE FUNCTION public.validate_feedback_attachment_insert();

-- Allow the service maintenance function to rewrite legacy attachment URLs.
CREATE OR REPLACE FUNCTION public.protect_feedback_admin_fields()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user NOT IN ('postgres','service_role','supabase_admin')
     AND (to_jsonb(NEW) - 'user_viewed_reply') IS DISTINCT FROM (to_jsonb(OLD) - 'user_viewed_reply')
     AND NOT public.has_admin_permission('feedback.manage') THEN
    RAISE EXCEPTION 'Users may only update whether they have viewed an administrator reply.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.feedback_attachment_maintenance()
RETURNS TABLE(bucket TEXT, object_name TEXT, referenced BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT o.bucket_id, o.name, EXISTS (
    SELECT 1 FROM public.feedbacks f, LATERAL public.feedback_media_urls(f.media_url) u(url)
    WHERE u.url = CASE WHEN o.bucket_id = 'covers'
      THEN 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/public/covers/' || o.name
      ELSE 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/authenticated/feedback-attachments/' || o.name END
  )
  FROM storage.objects o
  WHERE (o.bucket_id = 'covers' AND o.name ~ '^feedback-[A-Za-z0-9-]+\.[A-Za-z0-9]+$')
     OR (o.bucket_id = 'feedback-attachments' AND o.created_at < now() - interval '3 hours'
       AND NOT EXISTS (SELECT 1 FROM public.feedbacks f, LATERAL public.feedback_media_urls(f.media_url) u(url)
         WHERE u.url = 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/authenticated/feedback-attachments/' || o.name))
  ORDER BY o.created_at, o.name LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.finish_legacy_feedback_attachment(p_name TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE old_url TEXT; new_url TEXT;
BEGIN
  IF p_name !~ '^feedback-[A-Za-z0-9-]+\.[A-Za-z0-9]+$'
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'feedback-attachments' AND name = 'legacy/' || p_name)
  THEN RAISE EXCEPTION 'Private copy is missing'; END IF;
  old_url := 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/public/covers/' || p_name;
  new_url := 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/authenticated/feedback-attachments/legacy/' || p_name;
  UPDATE public.feedbacks f SET media_url = CASE WHEN btrim(f.media_url) = old_url THEN new_url
    ELSE replace(f.media_url, to_jsonb(old_url)::TEXT, to_jsonb(new_url)::TEXT) END
  WHERE EXISTS (SELECT 1 FROM public.feedback_media_urls(f.media_url) u(url) WHERE u.url = old_url);
  IF EXISTS (SELECT 1 FROM public.feedbacks f, LATERAL public.feedback_media_urls(f.media_url) u(url) WHERE u.url = old_url)
    THEN RAISE EXCEPTION 'Legacy reference remains'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.feedback_attachment_maintenance(), public.finish_legacy_feedback_attachment(TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.feedback_attachment_maintenance(), public.finish_legacy_feedback_attachment(TEXT) TO service_role;

DO $$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL AND to_regclass('vault.decrypted_secrets') IS NOT NULL
     AND to_regnamespace('net') IS NOT NULL THEN
    PERFORM cron.schedule('feedback-attachment-maintenance', '*/10 * * * *', $job$
      SELECT net.http_post(
        url := 'https://avxzgaozbfeqttmhmlld.supabase.co/functions/v1/feedback-attachment',
        headers := jsonb_build_object('apikey', secret.decrypted_secret),
        timeout_milliseconds := 120000)
      FROM vault.decrypted_secrets secret WHERE secret.name = 'wechat_sync_secret_key' LIMIT 1;
    $job$);
  END IF;
END;
$$;
NOTIFY pgrst, 'reload schema';
COMMIT;
