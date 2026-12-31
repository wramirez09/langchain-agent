-- Apply before deploying the five-month free plan. Never rerun the launch
-- migration's plan_overrides backfill on accounts created since launch.
create table public.free_query_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start timestamptz not null,
  used integer not null check (used between 1 and 5),
  primary key (user_id, period_start)
);

alter table public.free_query_usage enable row level security;
revoke all on public.free_query_usage from public, anon, authenticated;

-- Called only by the server after resolving the caller's plan. No user-supplied
-- timestamp or limit. Dashboard reads never reserve a query.
create function public.free_query_quota(p_user_id uuid, p_consume boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  v_signup timestamptz;
  v_now timestamptz := statement_timestamp();
  v_start timestamptz;
  v_end timestamptz;
  v_expires timestamptz;
  v_used integer;
  v_allowed boolean;
begin
  -- Supabase SQL Editor can mistake assignment targets for new tables
  -- and append invalid RLS statements. Use scalar assignments throughout.
  v_signup := (select created_at from auth.users where id = p_user_id);
  if v_signup is null or v_signup > v_now then
    raise exception 'Invalid account start time';
  end if;

  v_expires := v_signup + interval '5 months';
  if v_now >= v_expires then
    return jsonb_build_object('allowed', false, 'expired', true, 'used', null,
      'expiresAt', v_expires, 'resetsAt', null);
  end if;

  -- Anchor each anniversary independently (Jan 31 -> Feb 28 -> Mar 31).
  for i in reverse 4..0 loop
    v_start := v_signup + make_interval(months => i);
    if v_start <= v_now then
      v_end := v_signup + make_interval(months => i + 1);
      exit;
    end if;
  end loop;

  -- Serialize admissions even when this is the first query of the period.
  if p_consume then
    perform pg_advisory_xact_lock(hashtextextended('free_query:' || p_user_id::text, 0));
  end if;
  v_used := (select used from public.free_query_usage
    where user_id = p_user_id and period_start = v_start);
  if v_used is null then
    -- Preserve usage already logged in this period before rollout. Once the
    -- first reservation exists, completion logs must never be counted again.
    v_used := (select least(count(*), 5)
    from public.usage_logs
    where user_id = p_user_id and created_at >= v_start and created_at < v_end
      -- A query started in a prior period can complete in this one. After
      -- the first reservation, use only reservations for all future periods.
      and not exists (select 1 from public.free_query_usage where user_id = p_user_id)
      and usage_type in ('orchestrator', 'chat', 'mcp_tool', 'mcp_extract', 'mcp_resource'));
  end if;

  v_allowed := v_used < 5;
  if p_consume and v_allowed then
    v_used := v_used + 1;
    insert into public.free_query_usage (user_id, period_start, used)
    values (p_user_id, v_start, v_used)
    on conflict (user_id, period_start) do update set used = excluded.used;
  end if;

  return jsonb_build_object('allowed', v_allowed, 'expired', false,
    'used', v_used, 'expiresAt', v_expires,
    'resetsAt', case when v_end < v_expires then v_end end);
end;
$$;

revoke all on function public.free_query_quota(uuid, boolean) from public, anon, authenticated;
grant execute on function public.free_query_quota(uuid, boolean) to service_role;
