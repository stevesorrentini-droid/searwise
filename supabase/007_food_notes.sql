-- Searwise Mise: the chef's notepad (to-dos and ideas, by voice or typed), one list per venue.
--
-- ONLY ADDS a Searwise table, food_notes. Reuses public.my_venue() and public.set_updated_at(), like 001.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Run it BEFORE the Searwise code that uses it goes live.

create table if not exists public.food_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  kind text not null default 'idea' check (kind in ('todo', 'idea')),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists food_notes_venue_idx on public.food_notes (venue_id, created_at desc);
create index if not exists food_notes_user_idx on public.food_notes (user_id);

drop trigger if exists food_notes_set_updated_at on public.food_notes;
create trigger food_notes_set_updated_at
  before update on public.food_notes
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on table public.food_notes to authenticated;
alter table public.food_notes enable row level security;

drop policy if exists "Read own food notes" on public.food_notes;
create policy "Read own food notes" on public.food_notes
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Add own food notes" on public.food_notes;
create policy "Add own food notes" on public.food_notes
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Edit own food notes" on public.food_notes;
create policy "Edit own food notes" on public.food_notes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Delete own food notes" on public.food_notes;
create policy "Delete own food notes" on public.food_notes
  for delete to authenticated using ((select auth.uid()) = user_id);
