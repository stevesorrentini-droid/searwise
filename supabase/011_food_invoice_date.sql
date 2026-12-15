-- Searwise: Invoices & sales shows both the date printed on an invoice and when it was uploaded,
-- and that date can be fixed later (the kitchen side of Shakewise's 025 and 026).
--
-- doc_date is the day an invoice is filed under (its printed date, or the upload day when none was
-- read). invoice_date keeps the printed date on its own. created_at is when it was uploaded.
-- Invoices read back from before the tab have no invoice_date: the printed date wasn't kept then.
--
-- Only the invoice date can be changed, and only by a manager or owner of the venue, or by whoever
-- uploaded it. The day it's filed under follows: the new date, or the upload day when cleared.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 010. Run it BEFORE pushing
-- the code. Safe to run again.

alter table public.food_upload_history add column if not exists invoice_date date;

-- Invoices filed before this column: only a doc_date before the upload day is surely printed.
update public.food_upload_history
set invoice_date = doc_date
where kind = 'invoice'
  and source_key is null
  and invoice_date is null
  and doc_date < (created_at at time zone 'America/New_York')::date;

grant update (invoice_date) on table public.food_upload_history to authenticated;

drop policy if exists "Fix food invoice dates" on public.food_upload_history;
create policy "Fix food invoice dates" on public.food_upload_history
  for update to authenticated
  using (kind = 'invoice' and (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id))))
  with check (kind = 'invoice' and (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id))));

create or replace function public.food_upload_history_file_by_invoice_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.invoice_date is distinct from old.invoice_date then
    if new.kind <> 'invoice' then
      raise exception 'Only an invoice has an invoice date.';
    end if;
    if new.invoice_date is not null and (new.invoice_date > current_date + 1 or new.invoice_date < date '2000-01-01') then
      raise exception 'That date can''t be right: pick the date printed on the invoice.';
    end if;
    new.doc_date := coalesce(new.invoice_date, (new.created_at at time zone 'America/New_York')::date);
  end if;
  return new;
end;
$$;

drop trigger if exists food_upload_history_file_by_invoice_date on public.food_upload_history;
create trigger food_upload_history_file_by_invoice_date
  before update on public.food_upload_history
  for each row execute function public.food_upload_history_file_by_invoice_date();

notify pgrst, 'reload schema';
