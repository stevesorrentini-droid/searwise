-- Searwise: prep pars. A sub-recipe can have a par, in batches (2.5 is two and a half batches), so
-- after a prep count the Mise tab lists what to make: par minus what's on hand.
-- Only adds a column to a food_ table; never changes a Shakewise table. Safe to run twice.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.food_dishes
  add column if not exists prep_par numeric;
alter table public.food_dishes drop constraint if exists food_dishes_prep_par_check;
alter table public.food_dishes
  add constraint food_dishes_prep_par_check check (prep_par is null or (prep_par > 0 and prep_par <= 1000));

notify pgrst, 'reload schema';
