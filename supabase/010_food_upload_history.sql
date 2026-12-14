-- Searwise: Invoices & sales (the kitchen side of Shakewise's 023 and 024). A record of every invoice
-- saved and every sales report used: who sent it in, the date on it, the vendor, its lines and its
-- $ total, so the venue can look back by week, month, quarter or year. The file itself is not kept.
-- Everyone on the venue's team sees them; anyone who may count adds them (Searwise Pro once billing
-- is on); a Manager, or whoever sent one in, deletes it.
--
-- Also files what came in before the tab existed (Shakewise's 024): each saved invoice logged its
-- deliveries (food_deliveries, one row per ingredient, all with the same time), so those rows
-- together are the invoice, priced at each ingredient's price now; and each count with plates sold
-- is filed as the sales for the period it closes, at today's menu prices. Days are US Eastern.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Needs 008_team_access.sql. Safe to run again (each earlier invoice or count is filed once).

create table if not exists public.food_upload_history (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  -- Kept when a teammate deletes their account: the venue's history stays whole.
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  kind text not null check (kind in ('invoice', 'sales')),
  -- The invoice's date, or the last day a sales report covers (the day it's filed under).
  doc_date date not null,
  -- A sales report's first day (null for invoices, or a report with no dates on it).
  date_from date check (date_from is null or date_from <= doc_date),
  vendor text not null default '' check (char_length(vendor) <= 120),
  file_name text not null default '' check (char_length(file_name) <= 200),
  -- Invoice: what it cost (quantity x price per line). Sales report: what the plates sold for.
  total numeric not null default 0 check (total between -10000000 and 10000000),
  -- Invoice: packs. Sales report: plates sold.
  quantity numeric not null default 0 check (quantity between 0 and 10000000),
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and pg_column_size(lines) < 262144),
  created_at timestamptz not null default now(),
  -- Set only on rows read back from before the tab (deliveries:… or count:…), so each is filed once.
  source_key text
);

create index if not exists food_upload_history_venue_date_idx on public.food_upload_history (venue_id, doc_date desc);
create unique index if not exists food_upload_history_source_key_idx on public.food_upload_history (source_key);

alter table public.food_upload_history enable row level security;
grant select, insert, delete on table public.food_upload_history to authenticated;

drop policy if exists "Read venue food uploads" on public.food_upload_history;
create policy "Read venue food uploads" on public.food_upload_history
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Add own food uploads" on public.food_upload_history;
create policy "Add own food uploads" on public.food_upload_history
  for insert to authenticated
  with check ((select auth.uid()) = user_id and source_key is null and public.can_view_venue(venue_id) and public.searwise_inventory_allowed(venue_id));

drop policy if exists "Delete venue food uploads" on public.food_upload_history;
create policy "Delete venue food uploads" on public.food_upload_history
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

-- Earlier invoices, from deliveries.
insert into public.food_upload_history (venue_id, user_id, kind, doc_date, vendor, total, quantity, lines, created_at, source_key)
select g.venue_id, g.user_id, 'invoice', (g.created_at at time zone 'America/New_York')::date, g.vendor, g.total, g.quantity, g.lines, g.created_at, g.source_key
from (
  select
    d.venue_id,
    (array_agg(d.user_id))[1] as user_id,
    d.vendor,
    d.created_at,
    round(sum(d.packs * greatest(i.price, 0)), 2) as total,
    sum(d.packs) as quantity,
    jsonb_agg(
      jsonb_build_object('name', i.name, 'quantity', d.packs, 'price', greatest(i.price, 0), 'amount', round(d.packs * greatest(i.price, 0), 2))
      order by i.name
    ) as lines,
    'deliveries:' || d.venue_id || ':' || extract(epoch from d.created_at)::text as source_key
  from public.food_deliveries d
  join public.food_ingredients i on i.id = d.ingredient_id
  where d.venue_id is not null
    and d.created_at < coalesce(
      (select min(u.created_at) from public.food_upload_history u where u.venue_id = d.venue_id and u.kind = 'invoice' and u.source_key is null),
      'infinity'
    )
  group by d.venue_id, d.vendor, d.created_at
) g
on conflict (source_key) do nothing;

-- Earlier sales, from counts with plates sold.
insert into public.food_upload_history (venue_id, user_id, kind, doc_date, date_from, total, quantity, lines, created_at, source_key)
select
  c.venue_id,
  c.user_id,
  'sales',
  (c.counted_at at time zone 'America/New_York')::date,
  (c.prev_at at time zone 'America/New_York')::date,
  coalesce(s.total, 0),
  coalesce(s.quantity, 0),
  coalesce(s.lines, '[]'::jsonb),
  c.created_at,
  'count:' || c.id
from (
  select fc.*, lag(fc.counted_at) over (partition by fc.venue_id order by fc.counted_at) as prev_at
  from public.food_counts fc
  where fc.venue_id is not null
) c
cross join lateral (
  select
    round(sum(l.sold * coalesce(l.price, 0)), 2) as total,
    sum(l.sold) as quantity,
    jsonb_agg(
      jsonb_build_object('name', l.name, 'quantity', l.sold, 'price', l.price, 'amount', case when l.price is null then null else round(l.sold * l.price, 2) end)
      order by l.sold * coalesce(l.price, 0) desc, l.sold desc
    ) as lines
  from (
    select
      coalesce(nullif(e->>'name', ''), 'Dish') as name,
      (e->>'sold')::numeric as sold,
      (select dd.menu_price from public.food_dishes dd where dd.id::text = e->>'dishId') as price
    from jsonb_array_elements(c.sales) e
    where jsonb_typeof(e->'sold') = 'number' and (e->>'sold')::numeric > 0
  ) l
) s
where jsonb_array_length(c.sales) > 0
  and s.quantity > 0
  and c.created_at < coalesce(
    (select min(u.created_at) from public.food_upload_history u where u.venue_id = c.venue_id and u.kind = 'sales' and u.source_key is null),
    'infinity'
  )
on conflict (source_key) do nothing;

notify pgrst, 'reload schema';
