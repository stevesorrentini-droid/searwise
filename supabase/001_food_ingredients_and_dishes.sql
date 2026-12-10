-- Searwise: each venue's ingredient price list and saved dishes.
--
-- Searwise shares Shakewise's Supabase project, so one login (and one set of venues) works in
-- both apps. This file ONLY ADDS two new tables, food_ingredients and food_dishes. It does not
-- change any Shakewise table, function or policy. It reuses two things Shakewise already has:
--   public.venues          (014_venues.sql in Shakewise)
--   public.my_venue(uuid)  "is this venue one of mine?"
--   public.set_updated_at() (001_price_items.sql in Shakewise)
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Run it BEFORE the Searwise code that uses it goes live.

-- ---------- Ingredient price list ----------

create table if not exists public.food_ingredients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text not null default 'other'
    check (category in ('protein', 'seafood', 'produce', 'dairy', 'dry_goods', 'bakery', 'beverage', 'other')),
  -- What you pay for one pack (a case, a bag, a whole fish), and how big that pack is.
  price numeric(10, 2) not null check (price >= 0 and price <= 100000),
  pack_size numeric not null check (pack_size > 0 and pack_size <= 100000),
  pack_unit text not null
    check (pack_unit in ('oz', 'lb', 'g', 'kg', 'tsp', 'tbsp', 'floz', 'cup', 'qt', 'gal', 'ml', 'L', 'each')),
  -- Share left after trim and cooking: 0.62 means 62%. 1 = nothing lost.
  yield_pct numeric(6, 4) not null default 1 check (yield_pct > 0 and yield_pct <= 1),
  -- Inventory: how many packs to keep on hand.
  par numeric check (par is null or (par >= 0 and par <= 100000)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists food_ingredients_venue_idx on public.food_ingredients (venue_id, name);
create index if not exists food_ingredients_user_idx on public.food_ingredients (user_id);

drop trigger if exists food_ingredients_set_updated_at on public.food_ingredients;
create trigger food_ingredients_set_updated_at
  before update on public.food_ingredients
  for each row execute function public.set_updated_at();

-- Signed-in users may use the table; the policies limit them to their own rows and venues.
-- Signed-out visitors (anon) get no access at all.
grant select, insert, update, delete on table public.food_ingredients to authenticated;
alter table public.food_ingredients enable row level security;

drop policy if exists "Read own food ingredients" on public.food_ingredients;
create policy "Read own food ingredients" on public.food_ingredients
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Add own food ingredients" on public.food_ingredients;
create policy "Add own food ingredients" on public.food_ingredients
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Edit own food ingredients" on public.food_ingredients;
create policy "Edit own food ingredients" on public.food_ingredients
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Delete own food ingredients" on public.food_ingredients;
create policy "Delete own food ingredients" on public.food_ingredients
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------- Dishes and sub-recipes ----------

create table if not exists public.food_dishes (
  -- Made in the browser, so a dish built before signing in keeps its id when it moves in.
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 120),
  -- 'dish' is a plate on the menu; 'sub' is a sauce, stock or dressing used inside dishes.
  kind text not null default 'dish' check (kind in ('dish', 'sub')),
  -- Ingredient lines exactly as the plate builder keeps them (max 80).
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 80),
  -- What a sub-recipe batch makes (e.g. 16 fl oz), so dishes can use it by the ounce.
  makes_qty numeric check (makes_qty is null or (makes_qty > 0 and makes_qty <= 100000)),
  makes_unit text
    check (makes_unit is null or makes_unit in ('oz', 'lb', 'g', 'kg', 'tsp', 'tbsp', 'floz', 'cup', 'qt', 'gal', 'ml', 'L', 'each')),
  portions numeric not null default 1 check (portions > 0 and portions <= 10000),
  menu_price numeric(10, 2) check (menu_price is null or (menu_price >= 0 and menu_price <= 100000)),
  target_pct numeric(5, 2) check (target_pct is null or (target_pct > 0 and target_pct < 100)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists food_dishes_venue_idx on public.food_dishes (venue_id, kind, name);
create index if not exists food_dishes_user_idx on public.food_dishes (user_id);

drop trigger if exists food_dishes_set_updated_at on public.food_dishes;
create trigger food_dishes_set_updated_at
  before update on public.food_dishes
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on table public.food_dishes to authenticated;
alter table public.food_dishes enable row level security;

drop policy if exists "Read own food dishes" on public.food_dishes;
create policy "Read own food dishes" on public.food_dishes
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Add own food dishes" on public.food_dishes;
create policy "Add own food dishes" on public.food_dishes
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Edit own food dishes" on public.food_dishes;
create policy "Edit own food dishes" on public.food_dishes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Delete own food dishes" on public.food_dishes;
create policy "Delete own food dishes" on public.food_dishes
  for delete to authenticated using ((select auth.uid()) = user_id);
