-- Searwise: team access (the kitchen side of Shakewise's 019_team_access.sql).
--
-- Shakewise already added the team: venue_members, venue_invites, venue_role(), can_view_venue(),
-- can_edit_venue(), invite links. A venue's team is the same in both apps. Until now Searwise's
-- tables only ever let the person who made a row see it, so someone invited into a venue saw an
-- empty kitchen. This makes the kitchen the venue's, as the bar already is:
--   Owner and Manager: see and change ingredients, dishes, prices and deliveries; count inventory.
--   Staff:             see everything and count inventory (and fix their own counts). Change nothing else.
--   Mise notes stay each person's own, in any venue they're in.
-- Searwise Pro belongs to the venue: its live Searwise or both-apps subscription (whoever on its
-- team pays), or its owner's Pro code, or your own code.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Needs Shakewise's 019_team_access.sql (already run in production). Safe to run twice.
-- Changes nothing for anyone who isn't in someone else's venue.

-- 1. Is this venue on Searwise Pro? Security definer: teammates can't read the owner's subscription.
create or replace function public.searwise_venue_is_pro(v uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.subscriptions sub
      where sub.venue_id = v and sub.status in ('active', 'trialing', 'past_due')
        and sub.product in ('searwise', 'bundle')
    )
    or exists (
      select 1 from public.pro_codes c join public.venues ven on ven.user_id = c.redeemed_by
      where ven.id = v and c.pro_until > now()
    );
$$;
revoke all on function public.searwise_venue_is_pro(uuid) from public;

-- Saving counts and deliveries: during the beta, on a Searwise Pro venue, or with your own code.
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
      or public.searwise_venue_is_pro(v)
      or exists (
        select 1 from public.pro_codes c
        where c.redeemed_by = (select auth.uid())
          and c.pro_until > now()
      );
$$;
revoke all on function public.searwise_inventory_allowed(uuid) from public;
grant execute on function public.searwise_inventory_allowed(uuid) to authenticated;

-- The Searwise plan a teammate sees for a shared venue: 'pro' or 'free'. Null if you're not in it.
create or replace function public.searwise_venue_plan(v uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.venue_role(v) is null then null
              when public.searwise_venue_is_pro(v) then 'pro'
              else 'free' end;
$$;
revoke all on function public.searwise_venue_plan(uuid) from public;
grant execute on function public.searwise_venue_plan(uuid) to authenticated;

-- 2. Ingredients and dishes: everyone in the venue reads them; the owner and Managers change them.
drop policy if exists "Read own food ingredients" on public.food_ingredients;
drop policy if exists "Read venue food ingredients" on public.food_ingredients;
create policy "Read venue food ingredients" on public.food_ingredients
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own food ingredients" on public.food_ingredients;
create policy "Add own food ingredients" on public.food_ingredients
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_edit_venue(venue_id));
drop policy if exists "Edit own food ingredients" on public.food_ingredients;
create policy "Edit own food ingredients" on public.food_ingredients
  for update to authenticated
  using (public.can_edit_venue(venue_id))
  with check (public.can_edit_venue(venue_id));
drop policy if exists "Delete own food ingredients" on public.food_ingredients;
create policy "Delete own food ingredients" on public.food_ingredients
  for delete to authenticated using (public.can_edit_venue(venue_id));

drop policy if exists "Read own food dishes" on public.food_dishes;
drop policy if exists "Read venue food dishes" on public.food_dishes;
create policy "Read venue food dishes" on public.food_dishes
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own food dishes" on public.food_dishes;
create policy "Add own food dishes" on public.food_dishes
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_edit_venue(venue_id));
drop policy if exists "Edit own food dishes" on public.food_dishes;
create policy "Edit own food dishes" on public.food_dishes
  for update to authenticated
  using (public.can_edit_venue(venue_id))
  with check (public.can_edit_venue(venue_id));
drop policy if exists "Delete own food dishes" on public.food_dishes;
create policy "Delete own food dishes" on public.food_dishes
  for delete to authenticated using (public.can_edit_venue(venue_id));

-- 3. Counts: everyone in the venue reads them and may count. Staff change only their own counts.
drop policy if exists "Read own food counts" on public.food_counts;
drop policy if exists "Read venue food counts" on public.food_counts;
create policy "Read venue food counts" on public.food_counts
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own food counts" on public.food_counts;
create policy "Add own food counts" on public.food_counts
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id) and public.searwise_inventory_allowed(venue_id));
drop policy if exists "Edit own food counts" on public.food_counts;
create policy "Edit own food counts" on public.food_counts
  for update to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)))
  with check (
    public.searwise_inventory_allowed(venue_id)
    and (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)))
  );
drop policy if exists "Delete own food counts" on public.food_counts;
create policy "Delete own food counts" on public.food_counts
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

-- 4. Deliveries (from invoices): everyone reads them; the owner and Managers add and remove them,
-- always for an ingredient on the same venue's list.
drop policy if exists "Read own food deliveries" on public.food_deliveries;
drop policy if exists "Read venue food deliveries" on public.food_deliveries;
create policy "Read venue food deliveries" on public.food_deliveries
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own food deliveries" on public.food_deliveries;
create policy "Add own food deliveries" on public.food_deliveries
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.can_edit_venue(venue_id)
    and public.searwise_inventory_allowed(venue_id)
    and exists (select 1 from public.food_ingredients i where i.id = ingredient_id and i.venue_id = food_deliveries.venue_id)
  );
drop policy if exists "Delete own food deliveries" on public.food_deliveries;
create policy "Delete own food deliveries" on public.food_deliveries
  for delete to authenticated using (public.can_edit_venue(venue_id));

-- 5. Mise notes: your own, in any venue you're in (Staff keep notes too).
drop policy if exists "Add own food notes" on public.food_notes;
create policy "Add own food notes" on public.food_notes
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id));
drop policy if exists "Edit own food notes" on public.food_notes;
create policy "Edit own food notes" on public.food_notes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id));

notify pgrst, 'reload schema';
