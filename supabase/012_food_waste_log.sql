-- Searwise: the Waste log (the kitchen side of Shakewise's 027). Food that left the kitchen without
-- being sold: spoiled or expired, dropped or burnt, a prep mistake, staff meals, comps and plates sent
-- back. Logged waste is taken out of a count's unaccounted gap.
--
-- amount is in packs, like counts and deliveries (5 lb from a 40 lb case is 0.125). unit_cost is the
-- pack's cost when it was logged, so a later price change doesn't rewrite what the waste cost.
-- logged_at is when it happened (it can be backdated). Everyone on the venue's team sees the log;
-- anyone who may count adds to it (Searwise Pro once billing is on); a manager, or whoever logged
-- it, removes an entry.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 011. Run it BEFORE pushing
-- the code. Safe to run again.

create table if not exists public.food_waste_log (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  ingredient_id uuid not null references public.food_ingredients (id) on delete cascade,
  amount numeric not null check (amount > 0 and amount <= 10000),
  unit_cost numeric not null default 0 check (unit_cost between 0 and 1000000),
  reason text not null check (reason in ('spoiled', 'dropped', 'prep', 'staff', 'comp', 'other')),
  note text not null default '' check (char_length(note) <= 200),
  logged_at timestamptz not null default now() check (logged_at > '2000-01-01'),
  created_at timestamptz not null default now()
);

create index if not exists food_waste_log_venue_logged_idx on public.food_waste_log (venue_id, logged_at desc);

alter table public.food_waste_log enable row level security;
grant select, insert, delete on table public.food_waste_log to authenticated;

drop policy if exists "Read venue food waste" on public.food_waste_log;
create policy "Read venue food waste" on public.food_waste_log
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Log food waste" on public.food_waste_log;
create policy "Log food waste" on public.food_waste_log
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.can_view_venue(venue_id)
    and public.searwise_inventory_allowed(venue_id)
    and logged_at <= now() + interval '1 day'
    and exists (select 1 from public.food_ingredients i where i.id = ingredient_id and i.venue_id = food_waste_log.venue_id)
  );

drop policy if exists "Remove food waste" on public.food_waste_log;
create policy "Remove food waste" on public.food_waste_log
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

notify pgrst, 'reload schema';
