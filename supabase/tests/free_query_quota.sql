-- Run with psql against an empty disposable PostgreSQL database only.
-- No Supabase project, users or credentials required.
\set ON_ERROR_STOP on
begin;
create schema auth;
create table auth.users (id uuid primary key, created_at timestamptz);
create table public.usage_logs (user_id uuid, usage_type text, created_at timestamptz);
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role; end if;
end;
$$;
\ir ../migrations/20261221120000_free_query_quota.sql
\ir ../migrations/20261222120000_two_month_free_plan.sql

do $$
declare
  account uuid := gen_random_uuid();
  old_account uuid := gen_random_uuid();
  start_at timestamptz := statement_timestamp() - interval '1 day';
  result jsonb;
begin
  assert not has_function_privilege('anon','public.free_query_quota(uuid, boolean)','execute');
  assert not has_function_privilege('authenticated','public.free_query_quota(uuid, boolean)','execute');
  assert has_function_privilege('service_role','public.free_query_quota(uuid, boolean)','execute');

  insert into auth.users values (account, start_at), (old_account, start_at - interval '2 months 4 days');
  insert into public.usage_logs
    select account, kind, start_at from unnest(array['chat','orchestrator','mcp_tool','note_extract']) as kind;
  result := public.free_query_quota(account, false);
  assert (result->>'used')::integer = 3;
  assert (result->>'resetsAt')::timestamptz = start_at + interval '1 month';
  assert (result->>'expiresAt')::timestamptz = start_at + interval '2 months';
  assert not exists (select from public.free_query_usage);

  for i in 4..5 loop
    result := public.free_query_quota(account, true);
    assert (result->>'used')::integer = i and (result->>'allowed')::boolean;
  end loop;
  assert public.free_query_quota(account, true) @> '{"allowed":false,"used":5}';

  -- Simulate a prior period that ended while an old query was running.
  start_at := statement_timestamp() - interval '1 month 5 days';
  update public.free_query_usage set period_start = start_at where user_id = account;
  update auth.users set created_at = start_at where id = account;
  result := public.free_query_quota(account, true);
  assert result @> '{"allowed":true,"used":1,"resetsAt":null,"expired":false}';
  assert (result->>'expiresAt')::timestamptz = start_at + interval '2 months';
  for i in 2..5 loop
    result := public.free_query_quota(account, true);
    assert (result->>'used')::integer = i and (result->>'allowed')::boolean;
  end loop;
  assert public.free_query_quota(account, true) @> '{"allowed":false,"used":5,"resetsAt":null}';

  -- A user in month three of the previous plan has already expired.
  assert public.free_query_quota(old_account, false) @> '{"allowed":false,"expired":true,"resetsAt":null}';
  assert public.free_query_quota(old_account, true) @> '{"allowed":false,"expired":true,"resetsAt":null}';
  assert not exists (select from public.free_query_usage where user_id = old_account);
end;
$$;
rollback;
