-- Free tier: comp overrides + a quota index.
--
-- Entitlement is resolved by lib/billing/entitlement.ts:
--   paid  = a subscriptions row in active/trialing/past_due
--   comp  = a row in plan_overrides (admin-created accounts; unlimited, unmetered)
--   free  = everyone else, capped per UTC month by counting usage_logs
--
-- Until this ships, the web app had no plan gate at all — the paywall was
-- account creation — so every account without a live subscription had
-- unlimited, unbilled screenings. Admin-created accounts are meant to keep
-- that; canceled subscribers are meant to fall to free.
--
-- A separate table rather than a profiles column: `profiles` predates the
-- migrations folder, its full DDL is not in this repo, and admin-created users
-- may not have a profiles row at all.

create table if not exists public.plan_overrides (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  plan       text not null default 'comp' check (plan in ('comp')),
  note       text,
  created_at timestamptz not null default now()
);

-- Service role only. RLS on with no policies: the server reads this with the
-- service-role key; no browser client has any business with it.
alter table public.plan_overrides enable row level security;

-- Backfill: every existing account that has NEVER had a subscription row is
-- an admin-created (or legacy invited) account — comp it so nothing changes
-- for them. Canceled subscribers have a row and are deliberately NOT comped.
--
-- Must run BEFORE free signup is deployed: run after, and it would comp every
-- free user who signed up in between.
--
-- Preview what this will insert (run read-only first):
--   select u.id, u.email, u.created_at
--   from auth.users u
--   where not exists (select 1 from public.subscriptions s where s.user_id = u.id)
--   order by u.created_at;
insert into public.plan_overrides (user_id, plan, note)
select u.id, 'comp', 'backfill: no subscription at free-tier launch'
from auth.users u
where not exists (select 1 from public.subscriptions s where s.user_id = u.id)
on conflict (user_id) do nothing;

-- checkQuota counts a user's rows of a few usage types since the start of the
-- month on every free-tier request.
create index if not exists usage_logs_user_type_created_idx
  on public.usage_logs (user_id, usage_type, created_at);

-- getActiveSubscription filters by user and status.
create index if not exists subscriptions_user_status_idx
  on public.subscriptions (user_id, status);
