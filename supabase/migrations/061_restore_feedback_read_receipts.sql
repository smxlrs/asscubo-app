BEGIN;

DROP POLICY IF EXISTS "Users can update own feedbacks" ON public.feedbacks;

CREATE OR REPLACE FUNCTION public.mark_feedback_reply_viewed(p_feedback_id UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  UPDATE public.feedbacks
  SET user_viewed_reply = TRUE
  WHERE id = p_feedback_id AND user_id = auth.uid()
    AND reply IS NOT NULL AND user_viewed_reply IS NOT TRUE;
$$;

-- Existing released clients use the old named argument. Keep that RPC callable.
CREATE OR REPLACE FUNCTION public.mark_feedback_reply_viewed(feedback_id UUID, legacy BOOLEAN DEFAULT TRUE)
RETURNS VOID
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
  SELECT public.mark_feedback_reply_viewed(p_feedback_id => feedback_id);
$$;

REVOKE ALL ON FUNCTION public.mark_feedback_reply_viewed(UUID),
  public.mark_feedback_reply_viewed(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_feedback_reply_viewed(UUID),
  public.mark_feedback_reply_viewed(UUID, BOOLEAN) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
