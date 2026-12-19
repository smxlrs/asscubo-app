BEGIN;

ALTER TABLE public.legal_update_notices ADD COLUMN IF NOT EXISTS batch_id UUID;
CREATE INDEX IF NOT EXISTS legal_update_notices_latest_test_idx
  ON public.legal_update_notices (test_user_id, published_at DESC, id DESC)
  WHERE test_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS legal_update_confirmations_notice_idx
  ON public.legal_update_confirmations (notice_id);

CREATE OR REPLACE FUNCTION public.can_publish_legal_update(p_admin_id UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles caller
    JOIN public.profiles target ON target.id = COALESCE(p_admin_id, caller.id)
    WHERE caller.id = auth.uid() AND caller.is_banned IS NOT TRUE
      AND (target.id = caller.id OR caller.role = 'super_admin')
      AND (target.role = 'super_admin' OR (
        target.role = 'admin' AND NOT EXISTS (
          SELECT 1 FROM public.legal_update_publish_opt_outs WHERE admin_id = target.id
        )
      ))
  );
$$;

CREATE OR REPLACE FUNCTION public.super_admin_set_legal_update_access(
  p_user_id UUID, p_make_admin BOOLEAN, p_permissions TEXT[], p_can_publish BOOLEAN
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin' AND is_banned IS NOT TRUE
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

CREATE OR REPLACE FUNCTION public.publish_legal_update(p_documents TEXT[], p_test BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  new_batch UUID := gen_random_uuid();
  publication_time TIMESTAMPTZ;
BEGIN
  IF NOT public.can_publish_legal_update() THEN
    RAISE EXCEPTION 'Insufficient permission' USING ERRCODE = '42501';
  END IF;
  IF p_test IS NULL OR COALESCE(cardinality(p_documents), 0) NOT BETWEEN 1 AND 2
    OR EXISTS (SELECT 1 FROM unnest(p_documents) AS d(document)
      WHERE document IS NULL OR document NOT IN ('privacy', 'terms')) THEN
    RAISE EXCEPTION 'Select the updated documents' USING ERRCODE = '22023';
  END IF;

  IF NOT p_test THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('public.publish_legal_update', 0));
    IF EXISTS (
      SELECT 1 FROM public.legal_update_notices
      WHERE test_user_id IS NULL AND document = ANY (p_documents)
        AND published_at > clock_timestamp() - interval '60 seconds'
    ) THEN
      RAISE EXCEPTION 'A selected document was published in the last minute' USING ERRCODE = '23505';
    END IF;
  END IF;

  publication_time := clock_timestamp();
  INSERT INTO public.legal_update_notices(document, published_by, test_user_id, batch_id, published_at)
  SELECT DISTINCT document, auth.uid(), CASE WHEN p_test THEN auth.uid() END, new_batch, publication_time
  FROM unnest(p_documents) AS d(document);
END;
$$;

CREATE OR REPLACE FUNCTION public.pending_legal_updates()
RETURNS TABLE(id UUID, document TEXT, is_test BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH caller AS (
    SELECT u.id, u.created_at FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE u.id = auth.uid() AND p.is_banned IS NOT TRUE
  ), latest_test AS (
    SELECT n.id, n.batch_id FROM public.legal_update_notices n
    JOIN caller ON n.test_user_id = caller.id
    ORDER BY n.published_at DESC, n.id DESC LIMIT 1
  ), latest AS (
    (SELECT DISTINCT ON (n.document) n.id, n.document, FALSE AS is_test
     FROM public.legal_update_notices n CROSS JOIN caller
     WHERE n.test_user_id IS NULL AND n.published_at >= caller.created_at
     ORDER BY n.document, n.published_at DESC, n.id DESC)
    UNION ALL
    SELECT n.id, n.document, TRUE AS is_test
    FROM public.legal_update_notices n
    JOIN caller ON n.test_user_id = caller.id
    JOIN latest_test t ON n.batch_id = t.batch_id OR n.id = t.id
  )
  SELECT latest.* FROM latest
  WHERE NOT EXISTS (
    SELECT 1 FROM public.legal_update_confirmations c WHERE c.user_id = auth.uid() AND c.notice_id = latest.id
  )
  ORDER BY latest.is_test, latest.document;
$$;

CREATE OR REPLACE FUNCTION public.recent_legal_update_notices()
RETURNS TABLE(id UUID, document TEXT, published_at TIMESTAMPTZ, is_test BOOLEAN, confirmation_count BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.can_publish_legal_update() THEN
    RAISE EXCEPTION 'Insufficient permission' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT n.id, n.document, n.published_at, n.test_user_id IS NOT NULL,
    (SELECT count(*) FROM public.legal_update_confirmations c WHERE c.notice_id = n.id)
  FROM (
    SELECT notice.id, notice.document, notice.published_at, notice.test_user_id
    FROM public.legal_update_notices notice
    WHERE notice.test_user_id IS NULL OR notice.test_user_id = auth.uid()
    ORDER BY notice.published_at DESC, notice.id DESC LIMIT 20
  ) n
  ORDER BY n.published_at DESC, n.id DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.recent_legal_update_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recent_legal_update_notices() TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
