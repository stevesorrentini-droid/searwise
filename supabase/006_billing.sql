-- Searwise Pro billing. Safe to run more than once.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- Searwise and Shakewise share one subscriptions table (written only by the Stripe webhook that
-- Shakewise runs). This adds which app each subscription is for, and makes Searwise's inventory
-- tables need Searwise Pro once billing starts (the same switch Shakewise uses:
-- app_settings.pro_required_from / inventory_requires_pro).
--
-- 1. The one change to a shared table: a product column. Rows with no product are Shakewise
--    subscriptions from before Searwise. Adding a nullable column changes nothing for Shakewise.

alter table public.subscriptions
  add column if not exists product text;

do $$ begin
  alter table public.subscriptions
    add constraint subscriptions_product_check check (product is null or product in ('shakewise', 'searwise', 'bundle'));
exception when duplicate_object then null; end $$;

-- 2. May this person save Searwise inventory for venue v? Yes during the beta; after it, with a
--    live Searwise or bundle subscription on that venue, or an unexpired Pro code (codes cover both apps).
create or replace function public.searwise_inventory_allowed(v uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce(
        (select s.inventory_requires_pro or (s.pro_required_from is not null and now() >= s.pro_required_from)
           from public.app_settings s where s.id),
        false)
      or exists (
        select 1 from public.subscriptions sub
        where sub.venue_id = v
          and sub.user_id = (select auth.uid())
          and sub.status in ('active', 'trialing', 'past_due')
          and sub.product in ('searwise', 'bundle')
      )
      or exists (
        select 1 from public.pro_codes c
        where c.redeemed_by = (select auth.uid())
          and c.pro_until > now()
      );
$$;
revoke all on function public.searwise_inventory_allowed(uuid) from public;
grant execute on function public.searwise_inventory_allowed(uuid) to authenticated;

-- 3. Counts and deliveries can be read and deleted on any plan (your data stays yours), but adding
--    or changing them needs Pro once billing starts.
drop policy if exists "Add own food counts" on public.food_counts;
create policy "Add own food counts" on public.food_counts
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id) and public.searwise_inventory_allowed(venue_id));

drop policy if exists "Edit own food counts" on public.food_counts;
create policy "Edit own food counts" on public.food_counts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id) and public.searwise_inventory_allowed(venue_id));

drop policy if exists "Add own food deliveries" on public.food_deliveries;
create policy "Add own food deliveries" on public.food_deliveries
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.my_venue(venue_id)
    and public.searwise_inventory_allowed(venue_id)
    and exists (
      select 1 from public.food_ingredients i
      where i.id = ingredient_id and i.user_id = (select auth.uid()) and i.venue_id = food_deliveries.venue_id
    )
  );
