-- Shift handoff notes, for Shakewise (the bar) and Searwise (the kitchen): what the closing manager
-- leaves for the next one. What was 86'd, what's running low, what's left to do, and a note. The next
-- person sees the latest one first. One table for both apps (app says which), on the shared venues.
-- Anyone on the venue's team writes and reads them; a manager, or whoever wrote it, removes one.
-- Never edited: a handoff is a record of what was said. Safe to run twice.

create table if not exists public.shift_handoffs (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  app text not null check (app in ('shakewise', 'searwise')),
  eighty_six text not null default '' check (char_length(eighty_six) <= 1000),
  running_low text not null default '' check (char_length(running_low) <= 1000),
  left_to_do text not null default '' check (char_length(left_to_do) <= 1000),
  note text not null default '' check (char_length(note) <= 2000),
  initials text not null default '' check (char_length(initials) <= 12),
  created_at timestamptz not null default now(),
  constraint shift_handoffs_not_empty check (char_length(eighty_six) + char_length(running_low) + char_length(left_to_do) + char_length(note) > 0)
);

create index if not exists shift_handoffs_venue_app_created_idx on public.shift_handoffs (venue_id, app, created_at desc);

alter table public.shift_handoffs enable row level security;
grant select, insert, delete on table public.shift_handoffs to authenticated;

drop policy if exists "Read venue handoffs" on public.shift_handoffs;
create policy "Read venue handoffs" on public.shift_handoffs
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Write handoffs" on public.shift_handoffs;
create policy "Write handoffs" on public.shift_handoffs
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id));

drop policy if exists "Remove handoffs" on public.shift_handoffs;
create policy "Remove handoffs" on public.shift_handoffs
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

notify pgrst, 'reload schema';
