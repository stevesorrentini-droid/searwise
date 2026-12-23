-- Searwise: Menu check-up split into lists (Full menu, Signature dishes, Starters, Mains, Sides, Desserts).
-- A dish says which course it is, and can also be a signature (a signature main is on both lists).
-- Only adds to a food_ table; never changes a Shakewise table. Safe to run twice.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

-- starter, main, side or dessert; empty means it's on the full menu only.
alter table public.food_dishes
  add column if not exists course text;
alter table public.food_dishes drop constraint if exists food_dishes_course_check;
alter table public.food_dishes
  add constraint food_dishes_course_check check (course is null or course in ('starter', 'main', 'side', 'dessert'));

alter table public.food_dishes
  add column if not exists signature boolean not null default false;
