-- Searwise: a count in progress saves to the account as you go (autosave), like Shakewise's
-- 021_count_drafts.sql, in a kitchen table of its own (Shakewise's count_drafts holds one bar draft
-- per person per venue; a kitchen draft beside it would overwrite it).
--
-- Until now a kitchen count in progress lived only in the open page, until Save count. Now each
-- change is also kept here, one row per person per venue, so it survives a closed tab, a dead phone
-- or a switch to another device. It's a draft: it never shows in the counts list, food cost % or
-- reports until it's saved as a real count (food_counts), and Save or Discard removes it. Only its
-- owner sees it, and only while they're still on the venue's team.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Needs 008_team_access.sql. Safe to run again.

create table if not exists public.food_count_drafts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) < 524288),
  updated_at timestamptz not null default now(),
  primary key (user_id, venue_id)
);

alter table public.food_count_drafts enable row level security;
grant select, insert, update, delete on table public.food_count_drafts to authenticated;

drop policy if exists "Own food count drafts" on public.food_count_drafts;
create policy "Own food count drafts" on public.food_count_drafts
  for all to authenticated
  using ((select auth.uid()) = user_id and public.can_view_venue(venue_id))
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id));

notify pgrst, 'reload schema';
