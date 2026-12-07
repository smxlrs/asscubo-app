BEGIN;

CREATE TABLE public.legal_update_publish_opt_outs (
  admin_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE
);

CREATE TABLE public.legal_update_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document TEXT NOT NULL CHECK (document IN ('privacy', 'terms')),
  published_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  test_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE INDEX legal_update_notices_live_idx ON public.legal_update_notices
  (document, published_at DESC, id DESC) WHERE test_user_id IS NULL;
CREATE INDEX legal_update_notices_test_idx ON public.legal_update_notices
  (test_user_id, document, published_at DESC, id DESC) WHERE test_user_id IS NOT NULL;

CREATE TABLE public.legal_update_confirmations (
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  notice_id UUID REFERENCES public.legal_update_notices(id) ON DELETE CASCADE,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notice_id)
);

ALTER TABLE public.legal_update_publish_opt_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_update_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_update_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legal_update_publish_opt_outs, public.legal_update_notices,
  public.legal_update_confirmations FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.can_publish_legal_update(p_admin_id UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles caller
    JOIN public.profiles target ON target.id = COALESCE(p_admin_id, caller.id)
    WHERE caller.id = auth.uid() AND NOT caller.is_banned
      AND (target.id = caller.id OR caller.role = 'super_admin')
      AND (target.role = 'super_admin' OR (
        target.role = 'admin' AND NOT EXISTS (
          SELECT 1 FROM public.legal_update_publish_opt_outs WHERE admin_id = target.id
        )
      ))
  );
$$;

CREATE FUNCTION public.super_admin_set_legal_update_access(
  p_user_id UUID, p_make_admin BOOLEAN, p_permissions TEXT[], p_can_publish BOOLEAN
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin' AND NOT is_banned
  ) THEN
    RAISE EXCEPTION 'Insufficient permission' USING ERRCODE = '42501';
  END IF;
  PERFORM public.super_admin_set_admin_access(p_user_id, p_make_admin, p_permissions);
  IF p_make_admin AND NOT p_can_publish THEN
    INSERT INTO public.legal_update_publish_opt_outs(admin_id) VALUES (p_user_id) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.legal_update_publish_opt_outs WHERE admin_id = p_user_id;
  END IF;
END;
$$;

CREATE FUNCTION public.publish_legal_update(p_documents TEXT[], p_test BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.can_publish_legal_update() THEN
    RAISE EXCEPTION 'Insufficient permission' USING ERRCODE = '42501';
  END IF;
  IF p_test IS NULL OR COALESCE(cardinality(p_documents), 0) NOT BETWEEN 1 AND 2
    OR EXISTS (SELECT 1 FROM unnest(p_documents) AS d(document)
      WHERE document IS NULL OR document NOT IN ('privacy', 'terms')) THEN
    RAISE EXCEPTION 'Select the updated documents' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.legal_update_notices(document, published_by, test_user_id)
  SELECT DISTINCT document, auth.uid(), CASE WHEN p_test THEN auth.uid() END
  FROM unnest(p_documents) AS d(document);
END;
$$;

CREATE FUNCTION public.pending_legal_updates()
RETURNS TABLE(id UUID, document TEXT, is_test BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH latest AS (
    (SELECT DISTINCT ON (n.document) n.id, n.document, FALSE AS is_test
     FROM public.legal_update_notices n WHERE n.test_user_id IS NULL
     ORDER BY n.document, n.published_at DESC, n.id DESC)
    UNION ALL
    (SELECT DISTINCT ON (n.document) n.id, n.document, TRUE AS is_test
     FROM public.legal_update_notices n WHERE n.test_user_id = auth.uid()
     ORDER BY n.document, n.published_at DESC, n.id DESC)
  )
  SELECT latest.* FROM latest
  WHERE auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.legal_update_confirmations c WHERE c.user_id = auth.uid() AND c.notice_id = latest.id
  )
  ORDER BY latest.is_test, latest.document;
$$;

CREATE FUNCTION public.confirm_legal_updates(p_notice_ids UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(cardinality(p_notice_ids), 0) NOT BETWEEN 1 AND 2
    OR EXISTS (
      SELECT 1 FROM unnest(p_notice_ids) AS requested(id)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.legal_update_notices n
        WHERE n.id = requested.id AND (n.test_user_id IS NULL OR n.test_user_id = auth.uid())
      )
    ) THEN
    RAISE EXCEPTION 'Invalid notice confirmation' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.legal_update_confirmations(user_id, notice_id)
  SELECT auth.uid(), id FROM unnest(p_notice_ids) AS requested(id) ON CONFLICT DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.can_publish_legal_update(UUID),
  public.super_admin_set_legal_update_access(UUID, BOOLEAN, TEXT[], BOOLEAN),
  public.publish_legal_update(TEXT[], BOOLEAN), public.pending_legal_updates(),
  public.confirm_legal_updates(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_publish_legal_update(UUID),
  public.super_admin_set_legal_update_access(UUID, BOOLEAN, TEXT[], BOOLEAN),
  public.publish_legal_update(TEXT[], BOOLEAN), public.pending_legal_updates(),
  public.confirm_legal_updates(UUID[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
