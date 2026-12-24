-- Searwise: temperature and cooling logs, for the kitchen and the health inspector.
--
-- One row per reading: a cooler, freezer, hot or cold holding, or a delivery checked at receiving,
-- in °F. Cooling is two-stage (135°F to 70°F within 2 hours, then to 41°F within 6 hours in all), so
-- a cooling batch is several rows sharing cooling_id: the first reading's own id. A reading out of
-- range carries what was done about it (action). Anyone on the venue's team logs (line cooks take
-- temps; not a Pro feature); a manager, or whoever logged it, removes a reading.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 016. Run it BEFORE pushing
-- the code. Safe to run again.

create table if not exists public.food_temp_logs (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  kind text not null check (kind in ('cooler', 'freezer', 'hot_hold', 'cold_hold', 'receiving', 'cooling')),
  item text not null check (char_length(item) between 1 and 80),
  temp_f numeric not null check (temp_f between -60 and 500),
  cooling_id uuid,
  action text not null default '' check (char_length(action) <= 200),
  initials text not null default '' check (char_length(initials) <= 12),
  logged_at timestamptz not null default now() check (logged_at > '2000-01-01'),
  created_at timestamptz not null default now(),
  constraint food_temp_logs_cooling_check check ((kind = 'cooling') = (cooling_id is not null))
);

create index if not exists food_temp_logs_venue_logged_idx on public.food_temp_logs (venue_id, logged_at desc);

alter table public.food_temp_logs enable row level security;
grant select, insert, delete on table public.food_temp_logs to authenticated;

drop policy if exists "Read venue temp logs" on public.food_temp_logs;
create policy "Read venue temp logs" on public.food_temp_logs
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Log temps" on public.food_temp_logs;
create policy "Log temps" on public.food_temp_logs
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.can_view_venue(venue_id)
    and logged_at <= now() + interval '1 hour'
  );

drop policy if exists "Remove temp logs" on public.food_temp_logs;
create policy "Remove temp logs" on public.food_temp_logs
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

notify pgrst, 'reload schema';
