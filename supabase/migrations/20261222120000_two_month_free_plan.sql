-- Requires the existing free_query_usage table from 20261221120000.
-- Applies to all free accounts from signup. Preserve reservations and plan overrides.
CREATE OR REPLACE FUNCTION public.free_query_quota(p_user_id uuid, p_consume boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
DECLARE
  v_signup timestamptz;
  v_now timestamptz := statement_timestamp();
  v_start timestamptz;
  v_end timestamptz;
  v_expires timestamptz;
  v_used integer;
  v_allowed boolean;
BEGIN
  v_signup := (
    SELECT created_at
    FROM auth.users
    WHERE id = p_user_id
  );

  IF v_signup IS NULL OR v_signup > v_now THEN
    RAISE EXCEPTION 'Invalid account start time';
  END IF;

  v_expires := v_signup + INTERVAL '2 months';

  IF v_now >= v_expires THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'expired', true,
      'used', null,
      'expiresAt', v_expires,
      'resetsAt', null
    );
  END IF;

  -- Determine the monthly period from signup.

  FOR i IN REVERSE 1..0 LOOP
    v_start := v_signup + make_interval(months => i);

    IF v_start <= v_now THEN
      v_end := v_signup + make_interval(months => i + 1);
      EXIT;
    END IF;
  END LOOP;

  -- Prevent concurrent requests from exceeding the quota.

  IF p_consume THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(
        'free_query:' || p_user_id::text, 0
      )
    );
  END IF;

  v_used := (
    SELECT used
    FROM public.free_query_usage
    WHERE user_id = p_user_id
      AND period_start = v_start
  );

  -- Preserve usage recorded before migration.

  IF v_used IS NULL THEN
    v_used := (
      SELECT least(count(*), 5)
      FROM public.usage_logs
      WHERE user_id = p_user_id
        AND created_at >= v_start
        AND created_at < v_end
        AND NOT EXISTS (
          SELECT 1
          FROM public.free_query_usage
          WHERE user_id = p_user_id
        )
        AND usage_type IN (
          'orchestrator',
          'chat',
          'mcp_tool',
          'mcp_extract',
          'mcp_resource'
        )
    );
  END IF;

  v_allowed := v_used < 5;

  IF p_consume AND v_allowed THEN
    v_used := v_used + 1;

    INSERT INTO public.free_query_usage (
      user_id,
      period_start,
      used
    )
    VALUES (
      p_user_id,
      v_start,
      v_used
    )
    ON CONFLICT (user_id, period_start)
    DO UPDATE SET used = excluded.used;
  END IF;

  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'expired', false,
    'used', v_used,
    'expiresAt', v_expires,
    'resetsAt',
      CASE WHEN v_end < v_expires THEN v_end END
  );
END;
$function$;

revoke all on function public.free_query_quota(uuid, boolean) from public, anon, authenticated;
grant execute on function public.free_query_quota(uuid, boolean) to service_role;
