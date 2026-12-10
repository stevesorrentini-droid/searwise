-- Searwise database rules test. Runs on a throwaway local Postgres (not Supabase):
--   createdb t && psql -d t -f supabase/tests/food_access.sql
-- Sets up minimal stand-ins for Supabase auth and Shakewise's venues, runs the migration,
-- then acts as two signed-in users. Lines marked EXPECT ERROR must fail.

-- Minimal Supabase + Shakewise stand-ins
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated; grant usage on schema public to authenticated;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
create table public.venues (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, name text not null, created_at timestamptz default now());
create function public.my_venue(v uuid) returns boolean language sql stable set search_path = '' as $$ select exists (select 1 from public.venues where id = v and user_id = (select auth.uid())); $$;
grant execute on function public.my_venue(uuid) to authenticated;
grant select on public.venues to authenticated;
alter table public.venues enable row level security;
create policy rv on public.venues for select to authenticated using ((select auth.uid()) = user_id);
insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000001','a@x.com'),('bbbbbbbb-0000-0000-0000-000000000002','b@x.com');
insert into public.venues (id,user_id,name) values ('aaaaaaaa-1111-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','A kitchen'),('bbbbbbbb-1111-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002','B kitchen');

\i supabase/001_food_ingredients_and_dishes.sql
\i supabase/002_food_dishes_sold.sql
-- 002 again: safe to run twice
\i supabase/002_food_dishes_sold.sql
\i supabase/003_food_invoice_scans.sql
\i supabase/003_food_invoice_scans.sql
\i supabase/004_food_inventory.sql
\i supabase/004_food_inventory.sql
\i supabase/005_food_matrix.sql
\i supabase/005_food_matrix.sql

-- The server (service_role) logs one scan for each user
set role service_role;
insert into public.food_invoice_scans (user_id, media_type, bytes, line_count) values
  ('aaaaaaaa-0000-0000-0000-000000000001','application/pdf',1000,12),
  ('bbbbbbbb-0000-0000-0000-000000000002','image/jpeg',2000,8);
reset role;

\set ON_ERROR_STOP 0
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
-- A adds to own venue: ok
insert into public.food_ingredients (venue_id,name,category,price,pack_size,pack_unit,yield_pct) values ('aaaaaaaa-1111-0000-0000-000000000001','Salmon','seafood',85,10,'lb',0.62);
insert into public.food_dishes (id,venue_id,name,kind,lines) values (gen_random_uuid(),'aaaaaaaa-1111-0000-0000-000000000001','Seared salmon','dish','[]');
-- A into B's venue: EXPECT ERROR (row-level security)
insert into public.food_ingredients (venue_id,name,price,pack_size,pack_unit) values ('bbbbbbbb-1111-0000-0000-000000000002','Sneaky',1,1,'lb');
-- impossible values: EXPECT ERROR (check constraints)
insert into public.food_ingredients (venue_id,name,price,pack_size,pack_unit,yield_pct) values ('aaaaaaaa-1111-0000-0000-000000000001','Bad yield',1,1,'lb',1.5);
insert into public.food_ingredients (venue_id,name,price,pack_size,pack_unit) values ('aaaaaaaa-1111-0000-0000-000000000001','Bad unit',1,1,'bushel');
select 'A sees ingredients' as t, count(*) from public.food_ingredients;
-- Plates sold (002): ok, then EXPECT ERROR twice (negative, too big)
update public.food_dishes set sold = 90 where name = 'Seared salmon';
update public.food_dishes set sold = -1 where name = 'Seared salmon';
update public.food_dishes set sold = 2000000 where name = 'Seared salmon';
select 'A dish sold (expect 90)' as t, sold from public.food_dishes;
-- Food matrix (005): an object is ok; an array, then something huge: EXPECT ERROR x2
update public.food_dishes set matrix = '{"allergens":{"fish":"contains"},"checked":true}' where name = 'Seared salmon';
update public.food_dishes set matrix = '[]' where name = 'Seared salmon';
update public.food_dishes set matrix = jsonb_build_object('note', repeat('x', 5000)) where name = 'Seared salmon';
select 'A dish matrix (expect fish contains)' as t, matrix->'allergens'->>'fish' from public.food_dishes where name = 'Seared salmon';
-- Scan log: A sees only A's scan, and can't write one (that would dodge the daily limit): EXPECT ERROR
select 'A sees own scans (expect 1)' as t, count(*) from public.food_invoice_scans;
insert into public.food_invoice_scans (user_id, media_type, bytes) values ('aaaaaaaa-0000-0000-0000-000000000001','application/pdf',1);
delete from public.food_invoice_scans;
select 'A scans after delete attempt (expect 1)' as t, count(*) from public.food_invoice_scans;
-- Inventory (004): where it's kept; a made-up area: EXPECT ERROR
update public.food_ingredients set area = 'walk_in' where name = 'Salmon';
update public.food_ingredients set area = 'garage' where name = 'Salmon';
-- A count and a delivery in A's own venue: ok
insert into public.food_counts (venue_id, note, lines) values ('aaaaaaaa-1111-0000-0000-000000000001', 'Monday close', '[{"name":"Salmon"}]');
insert into public.food_deliveries (venue_id, ingredient_id, packs, vendor) values ('aaaaaaaa-1111-0000-0000-000000000001', (select id from public.food_ingredients where name = 'Salmon'), 2, 'Sysco');
-- Into B's venue, a zero delivery, and a note over 500 characters: EXPECT ERROR x4
insert into public.food_counts (venue_id) values ('bbbbbbbb-1111-0000-0000-000000000002');
insert into public.food_deliveries (venue_id, ingredient_id, packs) values ('bbbbbbbb-1111-0000-0000-000000000002', (select id from public.food_ingredients where name = 'Salmon'), 1);
insert into public.food_deliveries (venue_id, ingredient_id, packs) values ('aaaaaaaa-1111-0000-0000-000000000001', (select id from public.food_ingredients where name = 'Salmon'), 0);
insert into public.food_counts (venue_id, note) values ('aaaaaaaa-1111-0000-0000-000000000001', repeat('x', 501));
select 'A counts and deliveries (expect 1, 1)' as t, (select count(*) from public.food_counts), (select count(*) from public.food_deliveries);
-- A sub-recipe with its batch size
insert into public.food_dishes (id,venue_id,name,kind,lines,makes_qty,makes_unit) values (gen_random_uuid(),'aaaaaaaa-1111-0000-0000-000000000001','Beurre blanc','sub','[]',32,'floz');
-- B
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select 'B sees A ingredients' as t, count(*) from public.food_ingredients;
select 'B sees A dishes' as t, count(*) from public.food_dishes;
update public.food_ingredients set price = 0;
update public.food_dishes set sold = 1;
select 'B sees A counts, deliveries (expect 0, 0)', (select count(*) from public.food_counts), (select count(*) from public.food_deliveries);
delete from public.food_counts;
select 'B changed A sold (expect 0)', count(*) from public.food_dishes where sold = 1;
select 'B updated rows (expect 0)', count(*) from public.food_ingredients where price = 0;
-- anon
reset role; set role anon;
select count(*) from public.food_ingredients;
-- Removing an ingredient removes its deliveries (as the owner)
reset role; set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select 'A counts after B tried to delete (expect 1)' as t, count(*) from public.food_counts;
delete from public.food_ingredients where name = 'Salmon';
select 'A deliveries after removing Salmon (expect 0)' as t, count(*) from public.food_deliveries;
