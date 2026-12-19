BEGIN;

CREATE OR REPLACE FUNCTION public.admin_reply_to_feedback(p_feedback_id UUID, p_reply TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  admin_name TEXT;
  saved public.feedbacks%ROWTYPE;
  delivery_tokens JSONB;
BEGIN
  IF NOT public.has_admin_permission('feedback.manage') OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_banned IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'Feedback management permission is required' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(btrim(p_reply), '') IS NULL THEN
    RAISE EXCEPTION 'Reply is required' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(NULLIF(p.name, ''), u.email::TEXT, '管理员') INTO admin_name
  FROM public.profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = auth.uid();
  UPDATE public.feedbacks SET reply = btrim(p_reply), replied_at = clock_timestamp(),
    replied_by_name = admin_name, status = 'resolved', user_viewed_reply = FALSE
  WHERE id = p_feedback_id AND reply IS DISTINCT FROM btrim(p_reply)
  RETURNING * INTO saved;
  IF NOT FOUND THEN
    SELECT * INTO saved FROM public.feedbacks WHERE id = p_feedback_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Feedback not found' USING ERRCODE = '22023'; END IF;
    RETURN jsonb_build_object('feedback', to_jsonb(saved), 'tokens', '[]'::JSONB, 'changed', FALSE);
  END IF;
  SELECT COALESCE(jsonb_agg(t.token), '[]'::JSONB) INTO delivery_tokens
  FROM public.push_tokens t
  JOIN public.profiles recipient ON recipient.id = t.user_id
  WHERE t.user_id = saved.user_id AND recipient.is_banned IS NOT TRUE
    AND public.push_delivery_allowed(t.token);
  RETURN jsonb_build_object('feedback', to_jsonb(saved), 'tokens', delivery_tokens, 'changed', TRUE);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reply_to_feedback(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reply_to_feedback(UUID, TEXT) TO authenticated;

CREATE INDEX IF NOT EXISTS feedbacks_created_id_idx ON public.feedbacks(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS feedbacks_status_created_id_idx ON public.feedbacks(status, created_at DESC, id DESC);
NOTIFY pgrst, 'reload schema';
COMMIT;
