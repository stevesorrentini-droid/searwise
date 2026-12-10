-- Searwise: inventory counts, where each ingredient is kept, and deliveries from scanned invoices.
--
-- ONLY CHANGES Searwise's own tables: adds one column to food_ingredients and two new tables,
-- food_counts and food_deliveries. No Shakewise table is touched (Shakewise's inventory_counts and
-- deliveries are left alone). Reuses public.my_venue() and public.set_updated_at(), like 001.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Run it BEFORE the Searwise code that uses it goes live.

-- Where an ingredient is kept, so the count sheet follows a walk through the kitchen.
alter table public.food_ingredients
  add column if not exists area text
    check (area is null or area in ('walk_in', 'freezer', 'reach_in', 'dry', 'bar', 'other'));

-- ---------- Counts ----------

-- One row per count. Each line keeps the ingredient's name, pack and price as they were that day,
-- so an old count's value doesn't change when a price changes later.
create table if not exists public.food_counts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  counted_at timestamptz not null default now(),
  note text not null default '' check (char_length(note) <= 500),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 2000),
  -- Plates sold of each dish since the previous count, for variance.
  sales jsonb not null default '[]'::jsonb
    check (jsonb_typeof(sales) = 'array' and jsonb_array_length(sales) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists food_counts_venue_idx on public.food_counts (venue_id, counted_at desc);
create index if not exists food_counts_user_idx on public.food_counts (user_id);

drop trigger if exists food_counts_set_updated_at on public.food_counts;
create trigger food_counts_set_updated_at
  before update on public.food_counts
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on table public.food_counts to authenticated;
alter table public.food_counts enable row level security;

drop policy if exists "Read own food counts" on public.food_counts;
create policy "Read own food counts" on public.food_counts
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Add own food counts" on public.food_counts;
create policy "Add own food counts" on public.food_counts
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Edit own food counts" on public.food_counts;
create policy "Edit own food counts" on public.food_counts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Delete own food counts" on public.food_counts;
create policy "Delete own food counts" on public.food_counts
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------- Deliveries ----------

-- One row per ingredient per scanned invoice, in packs (the unit counts use), so the next count's
-- "Received" fills itself. Removing an ingredient removes its deliveries too.
create table if not exists public.food_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  ingredient_id uuid not null references public.food_ingredients (id) on delete cascade,
  packs numeric not null check (packs > 0 and packs <= 100000),
  vendor text not null default '' check (char_length(vendor) <= 120),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists food_deliveries_venue_idx on public.food_deliveries (venue_id, received_at desc);
create index if not exists food_deliveries_user_idx on public.food_deliveries (user_id);

grant select, insert, delete on table public.food_deliveries to authenticated;
alter table public.food_deliveries enable row level security;

drop policy if exists "Read own food deliveries" on public.food_deliveries;
create policy "Read own food deliveries" on public.food_deliveries
  for select to authenticated using ((select auth.uid()) = user_id);

-- The ingredient must be your own, in the same venue.
drop policy if exists "Add own food deliveries" on public.food_deliveries;
create policy "Add own food deliveries" on public.food_deliveries
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.my_venue(venue_id)
    and exists (
      select 1 from public.food_ingredients i
      where i.id = ingredient_id and i.user_id = (select auth.uid()) and i.venue_id = food_deliveries.venue_id
    )
  );

drop policy if exists "Delete own food deliveries" on public.food_deliveries;
create policy "Delete own food deliveries" on public.food_deliveries
  for delete to authenticated using ((select auth.uid()) = user_id);
