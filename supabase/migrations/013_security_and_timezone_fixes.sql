-- =====================================================================
-- 013_security_and_timezone_fixes.sql
-- 1. The two OLD recommendation tables (agent_recommendations, agent_recommendation_history)
--    allowed EVERYONE (even people who are not signed in) to read, change and delete them.
--    The app no longer uses them (it uses public.recommendations). This closes them.
--    The data is KEPT (nothing is dropped); nobody can reach it through the app any more.
-- 2. agent_leaderboard grouped records by the UTC date. The office works in Addis Ababa time (UTC+3),
--    so records saved between 00:00 and 03:00 Addis time landed on the wrong day in the agents' report.
--
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> Run
-- Safe: no money data is changed or deleted.
-- =====================================================================

-- 1. Close the old open tables -------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('agent_recommendations', 'agent_recommendation_history')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

do $$ begin
  if to_regclass('public.agent_recommendations') is not null then
    alter table public.agent_recommendations enable row level security;
    revoke all on public.agent_recommendations from anon, authenticated;
  end if;
  if to_regclass('public.agent_recommendation_history') is not null then
    alter table public.agent_recommendation_history enable row level security;
    revoke all on public.agent_recommendation_history from anon, authenticated;
  end if;
end $$;

-- 2. Leaderboard by Addis Ababa date --------------------------------------------------------
create or replace function public.agent_leaderboard(p_start date, p_end date)
returns table (
  agent_id            uuid,
  agent_name          text,
  daily_target        numeric,
  chat                numeric,
  forest              numeric,
  sand                numeric,
  royalty_unspecified numeric,
  trade               numeric,
  other               numeric
)
language sql
security definer
set search_path = public
stable
as $$
  select
    p.id,
    coalesce(nullif(trim(p.full_name), ''), p.username),
    coalesce(p.daily_target, 0),
    coalesce(sum(c.amount) filter (where trim(c.category) in ('Chat', 'Chat Royalty')), 0),
    coalesce(sum(c.amount) filter (where trim(c.category) in ('Royalty', 'Traffic Fines') and c.royalty_type = 'forest'), 0),
    coalesce(sum(c.amount) filter (where trim(c.category) in ('Royalty', 'Traffic Fines') and c.royalty_type = 'sand'), 0),
    coalesce(sum(c.amount) filter (where trim(c.category) in ('Royalty', 'Traffic Fines') and c.royalty_type is null), 0),
    coalesce(sum(c.amount) filter (where trim(c.category) = 'Trade Revenue'), 0),
    coalesce(sum(c.amount) filter (where c.category is null or trim(c.category) not in ('Chat', 'Chat Royalty', 'Royalty', 'Traffic Fines', 'Trade Revenue')), 0)
  from public.profiles p
  left join public.collections c
    on c.agent_id = p.id
   and (c.collected_at at time zone 'Africa/Addis_Ababa')::date between p_start and p_end
  where public.is_active_user()
    and coalesce(p.role, 'agent') = 'agent'
  group by p.id, p.full_name, p.username, p.daily_target;
$$;

revoke all on function public.agent_leaderboard(date, date) from public, anon;
grant execute on function public.agent_leaderboard(date, date) to authenticated;
