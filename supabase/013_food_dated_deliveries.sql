-- Searwise: what an invoice brought in counts on the invoice's date, not the day it was scanned
-- (the kitchen side of Shakewise's 028).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 012. Run it BEFORE pushing
-- the code. Safe to run again.
--
-- A count's Received fills in from the deliveries between the count before it and its own date, by
-- received_at. Until now received_at was when the invoice was saved, so an invoice scanned a week
-- late landed in the wrong count. The app now sets it to the invoice's date (midday), and tags each
-- delivery with its invoice on Invoices & sales (upload_id). When an invoice's date is fixed there,
-- its deliveries move with it: to midday on the new date, or back to when it was saved if cleared.
-- (No foreign key: the app files the invoice after its deliveries; the venue is checked instead.)

alter table public.food_deliveries add column if not exists upload_id uuid;
create index if not exists food_deliveries_upload_idx on public.food_deliveries (upload_id) where upload_id is not null;

-- Invoices read back from before the tab (010) were built from these deliveries: tie them together.
update public.food_deliveries d
set upload_id = u.id
from public.food_upload_history u
where d.upload_id is null
  and u.source_key = 'deliveries:' || d.venue_id || ':' || extract(epoch from d.created_at)::text;

create or replace function public.food_upload_history_move_deliveries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'invoice' and new.invoice_date is distinct from old.invoice_date then
    update public.food_deliveries d
    set received_at = case
      when new.invoice_date is null then new.created_at
      else (new.invoice_date + time '12:00') at time zone 'America/New_York'
    end
    where d.upload_id = new.id and d.venue_id = new.venue_id;
  end if;
  return new;
end;
$$;

revoke all on function public.food_upload_history_move_deliveries() from public, anon, authenticated;

drop trigger if exists food_upload_history_move_deliveries on public.food_upload_history;
create trigger food_upload_history_move_deliveries
  after update on public.food_upload_history
  for each row execute function public.food_upload_history_move_deliveries();

-- Invoices already given a date: their deliveries take it now.
update public.food_deliveries d
set received_at = (u.invoice_date + time '12:00') at time zone 'America/New_York'
from public.food_upload_history u
where d.upload_id = u.id and d.venue_id = u.venue_id and u.kind = 'invoice' and u.invoice_date is not null
  and d.received_at is distinct from (u.invoice_date + time '12:00') at time zone 'America/New_York';

notify pgrst, 'reload schema';
