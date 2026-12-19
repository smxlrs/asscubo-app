BEGIN;

CREATE OR REPLACE FUNCTION public.can_read_profile_avatar(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS owner
    WHERE owner.id = CASE
      WHEN p_object_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$'
      THEN split_part(p_object_name, '/', 1)::UUID
    END
      AND right(owner.avatar_url, length('/storage/v1/object/authenticated/avatars/' || p_object_name))
        = '/storage/v1/object/authenticated/avatars/' || p_object_name
      AND (
        owner.id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.profiles AS caller
          WHERE caller.id = auth.uid()
            AND caller.role IN ('admin', 'super_admin')
            AND caller.is_banned IS NOT TRUE
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_read_profile_avatar(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_profile_avatar(TEXT) TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read current avatars" ON storage.objects;
CREATE POLICY "Authenticated users can read current avatars"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND public.can_read_profile_avatar(name));

NOTIFY pgrst, 'reload schema';
COMMIT;
