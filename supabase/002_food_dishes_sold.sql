-- Searwise: plates sold per dish, for the Menu check-up's menu engineering
-- (stars, plowhorses, puzzles and dogs need to know what sells).
--
-- ONLY CHANGES Searwise's own food_dishes table (adds one column). No Shakewise table is touched.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.
-- Run it BEFORE the Searwise code that uses it goes live.

alter table public.food_dishes
  add column if not exists sold numeric
    check (sold is null or (sold >= 0 and sold <= 1000000));
