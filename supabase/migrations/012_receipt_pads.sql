-- =====================================================================
-- 012_receipt_pads.sql
-- Receipt pads: at month end an agent comes to the office and the ADMINISTRATOR gives him
-- a pad of receipts (normally 50) and records its receipt numbers here (for example 978601-978650). The app then shows, for every agent,
-- how many receipts were given, used and are left.
--
--   admin       : sees, adds, deletes (a wrong entry) pad records
--   vice admin  : NOTHING (cannot see the table at all)
--   agent       : NOTHING
--   accountant  : NOTHING
--
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> Run
-- Safe: it only ADDS a table, a function and rules. Nothing is changed or deleted.
-- =====================================================================

create table if not exists public.receipt_pads (
  id            uuid primary key default gen_random_uuid(),
  agent_id      uuid not null references public.profiles(id) on delete cascade,
  pad_count     integer not null check (pad_count between 1 and 1000),   -- = last number - first number + 1
  start_number  bigint  not null check (start_number >= 0),              -- first receipt number of the pad
  issued_date   date not null,
  notes         text,
  created_by    uuid default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now()
);

create index if not exists receipt_pads_agent_idx on public.receipt_pads (agent_id, issued_date desc);

-- The database refuses a pad for someone who is not an agent, and a date in the future (Addis Ababa time).
create or replace function public.receipt_pads_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = new.agent_id and coalesce(role, 'agent') = 'agent') then
    raise exception 'A receipt pad can only be given to a field agent.';
  end if;
  if new.issued_date > (now() at time zone 'Africa/Addis_Ababa')::date then
    raise exception 'The date cannot be in the future.';
  end if;
  new.created_by := auth.uid();
  new.notes := nullif(trim(coalesce(new.notes, '')), '');
  return new;
end $$;

drop trigger if exists receipt_pads_before_insert on public.receipt_pads;
create trigger receipt_pads_before_insert
  before insert on public.receipt_pads
  for each row execute function public.receipt_pads_before_insert();

alter table public.receipt_pads enable row level security;
revoke all on public.receipt_pads from anon;

drop policy if exists receipt_pads_select_admin on public.receipt_pads;
drop policy if exists receipt_pads_insert_admin on public.receipt_pads;
drop policy if exists receipt_pads_delete_admin on public.receipt_pads;

-- is_admin() is true ONLY for role = 'admin' (not for vice_admin)
create policy receipt_pads_select_admin on public.receipt_pads
  for select to authenticated using (public.is_admin());

create policy receipt_pads_insert_admin on public.receipt_pads
  for insert to authenticated with check (public.is_admin());

create policy receipt_pads_delete_admin on public.receipt_pads
  for delete to authenticated using (public.is_admin());

-- Check afterwards:
-- select to_regclass('public.receipt_pads') as tbl;
