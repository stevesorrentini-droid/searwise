-- Searwise: one row per invoice read by AI. Used to cap scans per account per day
-- (each read costs a few cents) and to see how much the feature is used.
--
-- ONLY ADDS a new Searwise table (food_invoice_scans). No Shakewise table is touched;
-- Shakewise's own invoice_scans is left alone, so each app keeps its own daily limit.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Run it BEFORE using invoice scanning.

create table if not exists public.food_invoice_scans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  media_type text not null,
  bytes integer not null,
  line_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists food_invoice_scans_user_day_idx on public.food_invoice_scans (user_id, created_at desc);

-- Only the server (secret key = service_role) writes; people can see their own scans.
grant select on table public.food_invoice_scans to authenticated;
grant select, insert on table public.food_invoice_scans to service_role;

alter table public.food_invoice_scans enable row level security;

drop policy if exists "Read own food invoice scans" on public.food_invoice_scans;
create policy "Read own food invoice scans" on public.food_invoice_scans
  for select to authenticated
  using ((select auth.uid()) = user_id);
