BEGIN;

CREATE OR REPLACE FUNCTION public.admin_list_registered_users(
  p_search TEXT DEFAULT '', p_offset INTEGER DEFAULT 0, p_limit INTEGER DEFAULT 26
)
RETURNS TABLE (
  id UUID, name TEXT, avatar_url TEXT, email TEXT, role TEXT,
  is_banned BOOLEAN, created_at TIMESTAMPTZ, has_push_token BOOLEAN
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  search_term TEXT := lower(btrim(COALESCE(p_search, '')));
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles caller
    WHERE caller.id = auth.uid() AND caller.role IN ('admin', 'super_admin')
      AND caller.is_banned IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY SELECT p.id, p.name, p.avatar_url, u.email::TEXT, p.role,
    p.is_banned, p.created_at, COALESCE(p.push_token <> '', FALSE)
  FROM public.profiles p JOIN auth.users u ON u.id = p.id
  WHERE search_term = ''
     OR strpos(lower(COALESCE(p.name, '')), search_term) > 0
     OR strpos(lower(COALESCE(u.email, '')), search_term) > 0
  ORDER BY CASE p.role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
    p.created_at DESC, p.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 26), 1), 51)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_registered_user(p_user_id UUID)
RETURNS TABLE (
  id UUID, name TEXT, avatar_url TEXT, email TEXT, role TEXT,
  is_banned BOOLEAN, created_at TIMESTAMPTZ, permissions TEXT[]
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  caller_role TEXT;
BEGIN
  SELECT caller.role INTO caller_role FROM public.profiles caller
  WHERE caller.id = auth.uid() AND caller.role IN ('admin', 'super_admin')
    AND caller.is_banned IS NOT TRUE;
  IF caller_role IS NULL THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY SELECT p.id, p.name, p.avatar_url, u.email::TEXT, p.role,
    p.is_banned, p.created_at,
    CASE WHEN caller_role = 'super_admin' THEN ARRAY(
      SELECT ap.permission FROM public.admin_permissions ap
      WHERE ap.admin_id = p.id ORDER BY ap.permission
    ) ELSE ARRAY[]::TEXT[] END
  FROM public.profiles p JOIN auth.users u ON u.id = p.id
  WHERE p.id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_registered_users(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_registered_user(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_registered_users(TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_registered_user(UUID) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
