-- Searwise: the food matrix (allergens and a front-of-house description for each dish).
--
-- ONLY CHANGES Searwise's own table: adds one column to food_dishes. No Shakewise table is
-- touched. Existing rows get an empty matrix ({}), so nothing already saved changes.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Run it BEFORE the Searwise code that uses it goes live (saving a dish sends this column).

alter table public.food_dishes
  add column if not exists matrix jsonb not null default '{}'::jsonb;

-- An object, and small: ten allergen marks, a description and a note (each up to 300 characters).
alter table public.food_dishes drop constraint if exists food_dishes_matrix_check;
alter table public.food_dishes
  add constraint food_dishes_matrix_check
  check (jsonb_typeof(matrix) = 'object' and pg_column_size(matrix) <= 4000);
