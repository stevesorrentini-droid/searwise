-- Searwise: prep on kitchen counts.
-- Sub-recipes (sauces, stocks, dressings, doughs) are counted like packs: whole batches plus tenths.
-- Each count keeps what was in one batch that day, so ingredients sitting in prep count as on hand.
-- Only adds to a food_ table; never changes a Shakewise table. Safe to run twice.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.food_counts
  add column if not exists prep jsonb not null default '[]'::jsonb;

alter table public.food_counts drop constraint if exists food_counts_prep_check;
alter table public.food_counts
  add constraint food_counts_prep_check
  check (jsonb_typeof(prep) = 'array' and jsonb_array_length(prep) <= 300);
