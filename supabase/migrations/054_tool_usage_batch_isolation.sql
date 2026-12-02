-- Isolate invalid rows while preserving the original RPC and accepted list.
BEGIN;
CREATE OR REPLACE FUNCTION public.record_tool_usage(p_sessions JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp SET lock_timeout='100ms' AS $$
DECLARE caller UUID:=auth.uid(); entry JSONB; item public.tool_usage_sessions%ROWTYPE;
  accepted UUID[]:='{}'::UUID[]; rejected UUID[]:='{}'::UUID[]; daily_count INTEGER;
BEGIN
  IF NOT public.tool_usage_collection_status() THEN RETURN jsonb_build_object('enabled',FALSE,'accepted',accepted,'rejected',rejected); END IF;
  IF jsonb_typeof(p_sessions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A batch must contain at most 20 sessions';
  END IF;
  IF jsonb_array_length(p_sessions)>20 THEN
    RAISE EXCEPTION 'A batch must contain at most 20 sessions';
  END IF;
  -- Never queue behind another statistics write or lock a business/profile row.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('tool-usage:'||caller::TEXT,0)) THEN
    RETURN jsonb_build_object('enabled',TRUE,'accepted',accepted,'rejected',rejected);
  END IF;
  SELECT count(*) INTO daily_count FROM tool_usage_sessions WHERE user_id=caller AND received_at>=date_trunc('day',now());
  FOR entry IN SELECT value FROM jsonb_array_elements(p_sessions) LOOP
    BEGIN
      item.session_id := (entry->>'session_id')::UUID;
    EXCEPTION WHEN data_exception THEN
      CONTINUE;
    END;
    IF item.session_id IS NULL THEN CONTINUE; END IF;
    BEGIN
      item.tool := entry->>'tool';
      item.started_at := (entry->>'started_at')::TIMESTAMPTZ;
      item.last_seen_at := (entry->>'last_seen_at')::TIMESTAMPTZ;
      item.duration_ms := (entry->>'duration_ms')::BIGINT;
    EXCEPTION WHEN data_exception THEN
      rejected:=array_append(rejected,item.session_id);
      CONTINUE;
    END;
    IF item.session_id IS NULL OR item.tool IS NULL OR item.tool NOT IN ('bus','train','dictionary','rate','classroom','studyroom','handbook','events')
      OR item.started_at IS NULL OR item.last_seen_at IS NULL OR item.duration_ms IS NULL
      OR NOT isfinite(item.started_at) OR NOT isfinite(item.last_seen_at)
      OR item.started_at<now()-interval '90 days' OR item.started_at>now()+interval '5 minutes'
      OR item.last_seen_at<item.started_at OR item.last_seen_at>now()+interval '5 minutes'
      OR item.duration_ms<0 OR item.duration_ms>21600000
      OR item.duration_ms>extract(epoch FROM (item.last_seen_at-item.started_at))*1000+1000 THEN
      rejected:=array_append(rejected,item.session_id);
      CONTINUE;
    END IF;
    IF NOT EXISTS(SELECT 1 FROM tool_usage_sessions WHERE user_id=caller AND session_id=item.session_id) THEN
      IF daily_count>=1000 THEN
        rejected:=array_append(rejected,item.session_id);
        CONTINUE;
      END IF;
      daily_count:=daily_count+1;
    END IF;
    INSERT INTO tool_usage_sessions(user_id,session_id,tool,started_at,last_seen_at,duration_ms)
      VALUES(caller,item.session_id,item.tool,item.started_at,item.last_seen_at,item.duration_ms)
    ON CONFLICT(user_id,session_id) DO UPDATE SET
      last_seen_at=GREATEST(tool_usage_sessions.last_seen_at,EXCLUDED.last_seen_at),
      duration_ms=GREATEST(tool_usage_sessions.duration_ms,EXCLUDED.duration_ms)
    WHERE tool_usage_sessions.tool=EXCLUDED.tool AND tool_usage_sessions.started_at=EXCLUDED.started_at;
    IF FOUND THEN
      accepted:=array_append(accepted,item.session_id);
    ELSE
      rejected:=array_append(rejected,item.session_id);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('enabled',TRUE,'accepted',accepted,'rejected',rejected);
END;
$$;
NOTIFY pgrst, 'reload schema';
COMMIT;
