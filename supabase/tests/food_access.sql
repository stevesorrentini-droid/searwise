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
-- Shakewise's billing tables, as they are live (004, 014, 015 in the Shakewise repo)
create table public.subscriptions (user_id uuid not null references auth.users(id) on delete cascade, venue_id uuid references public.venues(id), stripe_customer_id text not null, stripe_subscription_id text primary key, status text not null, price_id text, current_period_end timestamptz, cancel_at_period_end boolean not null default false, cancel_at timestamptz);
grant select on public.subscriptions to authenticated;
alter table public.subscriptions enable row level security;
create policy rs on public.subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create table public.app_settings (id boolean primary key default true check (id), inventory_requires_pro boolean not null default false, pro_required_from timestamptz);
insert into public.app_settings default values;
create table public.pro_codes (code text primary key, days int not null default 30, redeemed_by uuid references auth.users(id), redeemed_at timestamptz, pro_until timestamptz);
alter table public.pro_codes enable row level security;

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
\i supabase/006_billing.sql
\i supabase/006_billing.sql
\i supabase/007_food_notes.sql
\i supabase/007_food_notes.sql
\i supabase/014_food_count_prep.sql
\i supabase/014_food_count_prep.sql
\i supabase/015_food_menu_lists.sql
\i supabase/015_food_menu_lists.sql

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

-- Billing (006). During the beta A saved a count above with no subscription. Now billing starts.
reset role;
update public.app_settings set pro_required_from = now() - interval '1 day';
-- A Shakewise-only subscription (no product, as old rows are) doesn't give Searwise Pro
insert into public.subscriptions (user_id, venue_id, stripe_customer_id, stripe_subscription_id, status) values ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-1111-0000-0000-000000000001','cus_a','sub_a','active');
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
-- No Searwise Pro: EXPECT ERROR (row-level security)
insert into public.food_counts (venue_id, note) values ('aaaaaaaa-1111-0000-0000-000000000001', 'after beta, shakewise only');
select 'A can still read counts on free (expect 1)' as t, count(*) from public.food_counts;
-- The venue switches to the bundle: ok
reset role;
update public.subscriptions set product = 'bundle' where stripe_subscription_id = 'sub_a';
-- A made-up product: EXPECT ERROR (check constraint)
update public.subscriptions set product = 'cocktails' where stripe_subscription_id = 'sub_a';
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
insert into public.food_counts (venue_id, note) values ('aaaaaaaa-1111-0000-0000-000000000001', 'bundle');
select 'A counts with the bundle (expect 2)' as t, count(*) from public.food_counts;
-- B has a Pro code: ok
reset role;
insert into public.pro_codes (code, redeemed_by, pro_until) values ('CODE-B','bbbbbbbb-0000-0000-0000-000000000002', now() + interval '10 days');
set role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
insert into public.food_counts (venue_id, note) values ('bbbbbbbb-1111-0000-0000-000000000002', 'code');
select 'B counts with a code (expect 1)' as t, count(*) from public.food_counts;
-- The code runs out: EXPECT ERROR
reset role;
update public.pro_codes set pro_until = now() - interval '1 minute';
set role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
insert into public.food_counts (venue_id, note) values ('bbbbbbbb-1111-0000-0000-000000000002', 'expired code');
select 'B counts after the code ran out (expect 1)' as t, count(*) from public.food_counts;

-- Mise notes (007): your own venue only, and only you see them.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
insert into public.food_notes (venue_id, body, kind) values ('aaaaaaaa-1111-0000-0000-000000000001', 'Order shallots', 'todo');
-- Into B's venue: EXPECT ERROR (row-level security)
insert into public.food_notes (venue_id, body) values ('bbbbbbbb-1111-0000-0000-000000000002', 'sneaky');
-- An empty note: EXPECT ERROR (check)
insert into public.food_notes (venue_id, body) values ('aaaaaaaa-1111-0000-0000-000000000001', '');
-- A made-up kind: EXPECT ERROR (check)
insert into public.food_notes (venue_id, body, kind) values ('aaaaaaaa-1111-0000-0000-000000000001', 'x', 'grocery');
update public.food_notes set done = true;
select 'A notes, done (expect 1, true)' as t, count(*), bool_and(done) from public.food_notes;
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select 'B sees A notes (expect 0)' as t, count(*) from public.food_notes;
update public.food_notes set body = 'changed';
delete from public.food_notes;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select 'A note untouched by B (expect Order shallots)' as t, body from public.food_notes;

-- Prep on counts (014): a list kept with the count; anything else: EXPECT ERROR
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
insert into public.food_counts (venue_id, note, prep) values ('aaaaaaaa-1111-0000-0000-000000000001', 'with prep', '[{"dishId":"x","name":"Marinara","makes":"1.5 gal","cost":12,"full":2,"partial":0.5,"parts":[]}]');
select 'A count with prep (expect 1 batch line)' as t, jsonb_array_length(prep) from public.food_counts where note = 'with prep';
select 'Counts from before have no prep (expect true)' as t, bool_and(prep = '[]'::jsonb) from public.food_counts where note <> 'with prep';
-- Not a list: EXPECT ERROR (check)
insert into public.food_counts (venue_id, note, prep) values ('aaaaaaaa-1111-0000-0000-000000000001', 'bad prep', '{"dishId":"x"}');
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select 'B sees A prep (expect 0)' as t, count(*) from public.food_counts where note = 'with prep';

-- Menu lists (015): a course and a signature tick; a made-up course: EXPECT ERROR
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
update public.food_dishes set course = 'main', signature = true where name = 'Seared salmon';
select 'A salmon on the menu (expect main, true)' as t, course, signature from public.food_dishes where name = 'Seared salmon';
-- EXPECT ERROR (check)
update public.food_dishes set course = 'brunch' where name = 'Seared salmon';
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
update public.food_dishes set signature = false;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select 'A salmon untouched by B (expect true)' as t, signature from public.food_dishes where name = 'Seared salmon';
