# Searwise

[![Tests](https://github.com/stevesorrentini-droid/searwise/actions/workflows/tests.yml/badge.svg)](https://github.com/stevesorrentini-droid/searwise/actions/workflows/tests.yml)

**Know what every plate costs.** Plate costing for kitchens, and a sister app to [Shakewise](https://www.shakewise.app).

The free calculator costs any dish from what you pay for each ingredient, takes trim and cooking loss into account, and tells you the menu price that hits your target food cost %. No login needed.

Built and tested by [Steven Sorrentini](https://github.com/stevesorrentini-droid): QA and test automation, with a background running hospitality operations.

## What it does

| Feature | Where | Status |
| --- | --- | --- |
| Costing engine: units, yield and trim, recipes, nested sub-recipes, pricing, menu engineering | `src/lib/costing.ts` | Done |
| Plate cost calculator (free, no login) | `src/components/PlateCalculator.tsx` | Done |
| Yield test calculator (free, no login) | `src/components/YieldCalculator.tsx` | Done |
| **Sign in with an email link or code** (ported from Shakewise) | `src/components/AuthProvider.tsx`, `SignInForm.tsx` | Done |
| **One login with Shakewise**: same accounts and venues; each venue has its bar (Shakewise) and its kitchen (Searwise) | `src/lib/venues.ts` | Done |
| **Ingredient price list**: what you buy, by the pack, with its yield and par | `src/components/IngredientsView.tsx` | Done |
| **Dishes follow the price list**: a line picked from the list reprices when its price changes | `src/lib/dishes.ts` | Done |
| **Saved dishes**, opened again on any device | `src/components/KitchenProvider.tsx` | Done |
| **Guest work moves in**: ingredients and dishes made before signing in move into the venue, still linked | `src/components/KitchenProvider.tsx` | Done |
| **Sub-recipes**: sauces, stocks and dressings costed per batch ("makes 32 fl oz") and used in any dish by the ounce or cup; they can nest, and a price change flows through every plate that uses them | `src/components/PlateCalculator.tsx`, `src/lib/dishes.ts` | Done |
| **Menu check-up**: every dish on one screen, worst food cost % first, the price that fixes anything over target, and Star / Plowhorse / Puzzle / Dog once plates sold are entered. Split into lists: Full menu, Signature dishes, Starters, Mains, Sides and Desserts. Each dish gets a course and an optional signature tick (a signature main is on both lists), and each list has its own totals and its own Stars and Dogs | `src/components/MenuCheck.tsx`, `src/lib/menu-check.ts` | Done |
| **Expo, the help assistant**: a button in the corner answers common kitchen questions on the spot from a list (no AI, nothing sent, no account needed). Signed in, anything else goes to a small, fast model with a short guide to the app, the last few messages and the open tab, never prices, counts or files; 30 a day each, logged in `food_invoice_scans` so it never uses up invoice scans | `src/components/HelpAgent.tsx`, `src/lib/help.ts`, `src/app/api/help/route.ts` | Done |
| **Contact**: at the top and bottom of the page, a name, an email to reply to and a message. Searwise has no mail sending of its own, so it posts to Shakewise's contact endpoint (same accounts), which allows only Searwise's site and marks the email as from Searwise. Under the sign-in code box, a tip to check Spam and mark the email Not spam | `src/components/ContactButton.tsx`, `src/lib/inbox-hint.ts` | Done |
| **Printable count sheet**: **Print a count sheet to count on paper** under Start a count: a PDF with every ingredient area by area in walking order (unplaced ones after), A to Z, each with its pack and category, its par when set, and empty boxes for Full, Open (in the pack's own unit) and Notes; then the prep, in batches and tenths. Date and Counted by at the top, no costs anywhere | `src/lib/printable-count.ts` | Done |
| **Invoice scanning**: a photo or PDF from Sysco, US Foods or any vendor is read by AI (packs like "4/5 LB" multiplied out, catch weight saved per lb), matched to your ingredients, checked line by line, then saved; shows the prices that rose and the dishes they push over target. A built-in sample invoice works with no account | `src/components/InvoiceScanner.tsx`, `src/lib/invoice.ts`, `src/app/api/invoices/read/route.ts` | Done |
| **Inventory**: count area by area (walk-in, freezer, reach-ins, dry storage) as full packs plus the open one; what it's worth; an order list from pars; what was used between counts, and how much of it the plates sold explain (through sub-recipes and yield). Received fills itself from scanned invoices. Prep (sub-recipes with a batch size, like a marinara that makes 1.5 gal) is counted in batches plus the open one; its value joins the count, and the ingredients in it still count as on hand, so a fresh batch of sauce isn't read as tomatoes used | `src/components/InventoryView.tsx`, `src/lib/inventory.ts` | Done |
| **Upload and download counts**: an Upload inventory button on the Inventory tab (the main button when the price list is empty) and an upload card on the Ingredients tab. Upload an old inventory from Excel (.xlsx), CSV, a Google Sheets link, or a PDF or photo the AI reads. Columns, area sections and two-row headers ("EOM" over "TOTAL") are found on their own; the counted column wins over end-of-month, a workbook with a tab per month lets the chef pick the tab, and the tab's month sets the date; every line is checked before saving, new items join the price list, and the count is saved on the day it was taken. Download any count as Excel (with a SUM total), a printable PDF, or paste it into a new Google Sheet | `src/components/InventoryImport.tsx`, `src/components/CountExport.tsx`, `src/lib/inventory-import.ts`, `src/lib/inventory-export.ts`, `src/lib/table-files.ts` | Done |
| **Send the order**: under a count's order list, **Copy order**, **Share** (on phones, to Messages, WhatsApp or email) or **Email**, as a plain message for the rep: the kitchen and date, then each line by category A to Z, like "- Chicken breast: 2 × 40 lb". No prices on it | `src/lib/order-message.ts`, `src/components/OrderSend.tsx` | Done |
| **Orders by vendor**: once invoices have been scanned, a count's order list splits by the vendor that last delivered each item (Sysco, US Foods, the produce guy), each with its own Copy, Share and Email, so each rep gets only their part. Items no scanned invoice has brought in yet are listed last | `src/lib/order-vendors.ts` | Done |
| **Count faster with Enter**: on the count sheet, Enter in a Full, Open or Received box goes to the same box on the next ingredient, down the column like a spreadsheet; phone keyboards show Next. On the last one it leaves the box, which saves | `src/lib/enter-next.ts` | Done |
| **Plate cost in view on a phone**: while working on a plate's lines, a slim bar at the top shows the live plate cost, food cost % (green on target, red over) and suggested price; it steps aside when the price check is on screen, and tapping it jumps there | `src/components/CostBar.tsx` | Done |
| **Prep list from pars**: a sub-recipe can have a **Prep par** (batches to keep on hand). The Mise tab then shows a **Prep list**: each par less what the last count found, rounded up to the half batch ("Marinara: make 2 batches · have 1.4 · par 3"), with no count yet the whole par. **Add to to-dos** puts it on the Mise list to check off through the shift. Needs `supabase/016_food_prep_par.sql` | `src/lib/prep.ts`, `src/components/PrepList.tsx` | Done |
| **Install on a phone**: **Get the app** in the footer puts Searwise on the home screen with its own icon (the skillet mark); it opens full screen like an app (no app store). Chrome and Edge open their one-tap install prompt. Apple lets no website add itself on iPhone, so a bubble points right at Safari's button (Share in the bottom bar, ⋯ in Safari 26, Share at the top on iPad), and in Instagram it says to open the page in Safari first; it also shows once, a few seconds into a first visit on an iPhone. Hidden once installed. Searwise opens on the tab you last used | `src/app/manifest.ts`, `src/components/InstallButton.tsx` | Done |
| **Search everything**: one box above the tabs for any dish, sub-recipe or ingredient, or a tool by what it's for ("cooling" opens Temps, "allergens" the Food matrix, "day dots" Mise). Tap a result, or Enter for the first (arrows move): a dish opens on Plate cost, an ingredient on Ingredients, scrolled to and lit up. Accents and case don't matter | `src/lib/search.ts`, `src/components/SearchBox.tsx` | Done |
| **Shift handoff**: at the top, the last shift's handoff (86'd, running low, left to do, a note, who wrote it) until you tap **Got it**; **Copy** puts it in a group chat as a message. **Write handoff** leaves one for the next shift (one per line or comma-separated). Kept with the venue for every team member; a manager or whoever wrote it removes one. Needs `supabase/018_shift_handoffs.sql` | `src/lib/handoff.ts`, `src/components/HandoffCard.tsx` | Done |
| **Today**: signed in, a card above the tabs lists what needs the kitchen this shift, most urgent first: cooling batches on the clock (red when due within 30 minutes or missed), units temped this week but not yet today, the prep list, what's below par at the last count with roughly what it costs, prices up 3% or more on the last invoice, and a count 7+ days old. Tap a line to open its tab. Hide folds it to one line and is remembered; it refreshes when you come back to the tab | `src/lib/today.ts`, `src/components/TodayCard.tsx` | Done |
| **Temps (temperature and cooling log)**: its own tab. Log a Cooler, Freezer, Cold holding, Hot holding or Receiving check in a few taps (the usual units are one tap, initials remembered); safe is 41°F or below (0°F for freezers, 135°F or above for hot holding), and anything out of range won't save without what was done about it. **Cooling** starts a clock: 70°F within 2 hours, 41°F within 6 hours in all, with time left shown and a missed batch asking what was done. The last 7 days by day, problems in red; a manager or whoever logged it removes a reading. **PDF, 7 or 30 days** for the health inspector. Free for every team member. Needs `supabase/017_food_temp_logs.sql` | `src/lib/temp-logs.ts`, `src/components/TempLog.tsx` | Done |
| **Prep labels**: under Mise, **Prep labels** prints day-dot labels on Avery 5160 address labels (30 a sheet): what it is (the sub-recipes are suggested, or type anything), made on, use by (made + the days you set), and initials, with a stripe in the use-by day's color (Mon blue, Tue yellow, Wed red, Thu brown, Fri green, Sat orange, Sun black). Start at any label on a used sheet; initials are remembered on the device | `src/lib/prep-labels.ts`, `src/components/PrepLabels.tsx` | Done |
| **Recipe cards**: on a saved plate or sub-recipe, **Recipe card (PDF)** makes a card for the line, scaled to how many you're making (1, 5, 10, 20 or 50 plates; half a batch up to 4 batches), with the bigger unit beside big amounts (140 oz (8.75 lb)), what a batch makes, the checked allergens and the description. **All recipe cards** puts every dish and sub-recipe in one PDF for the prep binder. No costs on it | `src/lib/recipe-card.ts`, `src/components/RecipeCardButtons.tsx` | Done |
| **Food matrix**: its own tab. After a plate is saved, Searwise suggests its allergens (the nine US major allergens, plus gluten) from its own name and the names of its ingredients and sub-recipes, all the way down (butter in the beurre blanc is milk; soy sauce is soy and wheat; furikake is sesame and fish), and the chef confirms each one as contains, can be left off, or not in it, with a description and a note for servers. Only checked dishes print, on white paper or as a PDF, and a dish asks to be checked again when a new ingredient brings a new allergen | `src/components/FoodMatrix.tsx`, `src/components/PlateAllergens.tsx`, `src/lib/allergens.ts`, `src/lib/matrix-export.ts` | Done |
| **Switch to Shakewise signed in**: "Shakewise ↗" in the header. The server makes a one-time sign-in pass (Supabase `generateLink`, nothing emailed) and sends you to Shakewise's fixed address with it in the #fragment; Shakewise trades it for its own session and opens the same venue. Arriving from Shakewise works the same way | `src/lib/app-switch.ts`, `src/app/api/switch/route.ts` | Done |
| **The Pass**: signed in with more than one venue, every venue on one screen: its menu food cost % (and how many dishes are over target), its last count, and a line for its bar in Shakewise with a **Bar ↗** door. Pick one to open its kitchen; "All venues" goes back. One venue goes straight to the kitchen | `src/components/ThePass.tsx`, `src/lib/pass.ts` | Done |
| **Mise**: the chef's notepad. Tap the mic and talk (the phone's own speech-to-text, nothing sent to AI); "next note" or a new line starts another note. Each note is sorted into a to-do or an idea (one tap to flip), to-dos check off, and the open ones copy as a list to text the sous chef. Signed out it stays in the tab; signed in it's saved per venue. Free | `src/lib/notes.ts`, `src/components/MiseView.tsx`, `supabase/007_food_notes.sql` | Done |
| **Invoice dates and Invoices & sales**: every invoice shows the date printed on it and when it was uploaded; a past invoice's date can be fixed, and it moves to that week, month and year | `src/components/UploadsHistory.tsx`, `supabase/011_food_invoice_date.sql` | Done |
| **Waste log**: spoiled or expired, dropped or burnt, prep mistakes, staff meals, comps; it comes out of the gap between counts and shows on the count and its download | `src/components/WasteLog.tsx`, `supabase/012_food_waste_log.sql` | Done |
| **By the date it happened**: what an invoice brought in counts on its printed date (fixing the date moves it); a count's Received follows its date; a saved count shows invoices dated into it with **Update Received from invoices**; food cost for a month, quarter, year or **any dates**, with purchases and waste | `src/lib/food-cost.ts`, `supabase/013_food_dated_deliveries.sql` | Done |
| **Add a past month**: a month closed out on the kitchen's own sheet (Excel or CSV, read with no AI, bar lines left out) or typed in: opening, purchases, closing, what left unsold and food sales. It shows as that month's food cost, marked From your sheet, and in quarters and years | `src/components/MonthTotalsForm.tsx`, `src/lib/month-totals.ts`, `supabase/019_food_month_totals.sql` | Done |
| **Searing while it reads**: while a file uploads and is read, a steak sears and flips in a copper pan (still with reduce motion on) | `src/components/SearLoader.tsx` | Done |
| **Instagram opening screen**: visitors from Instagram (`searwise.app/ig`, instagram.com, Instagram's browser) open on "What does your plate really cost?" with a quick calculator, then a free sign-up; one tap to the full app or the voice count | `src/components/ArrivalHero.tsx`, `src/lib/arrival.ts` | Done |
| **Inventory demo (signed out)**: count an example kitchen by tapping or by voice (read in the browser, no AI, no account); Save count asks for the email | `src/components/InventoryDemo.tsx`, `src/lib/inventory-demo.ts` | Done |
| **Not saved yet**: signed out with ingredients or dishes made, a bar says they last until the tab closes, takes an email right there and warns before closing | `src/components/UnsavedBanner.tsx` | Done |
| **Menu check-up download**: the list shown, as Excel or PDF | `src/lib/menu-report.ts` | Done |
| **Marketing pages (signed out)**: one h1, hero buttons, three jobs with real screenshots (`npx playwright test -c screens.config.ts` retakes them), Free and Pro cards, FAQ with FAQPage markup, founder block; `/pricing`, `/about`, `/vs/marketman` (MarketMan's facts from its pricing page, dated), `/privacy`, `llms.txt`, Organization schema | `src/app/page.tsx`, `src/components/PricingSection.tsx`, `src/lib/proof.ts` | Done |
| **HeyCatch analytics**: on only with Searwise's own key, `NEXT_PUBLIC_HEYCATCH_KEY` in Vercel (publishable); short links `/a`–`/z`, `/0`–`/9` | `src/instrumentation-client.ts`, `src/lib/heycatch-key.ts`, `next.config.ts` | Needs the key |
| **Searwise Pro** ($49/month per venue, or $69 with Shakewise Pro): invoice scanning and inventory. Everything else stays free. Free during the beta until January 1, 2027, then a 30-day trial (card needed). A venue already on Shakewise Pro adds Searwise to the same Stripe subscription (switched to the bundle price, prorated) instead of paying twice. Pro codes from Shakewise cover both apps. Terms at `/terms` | `src/lib/billing.ts`, `src/components/PlanProvider.tsx`, `src/components/Upgrade.tsx`, `src/app/api/billing/`, `src/app/terms/page.tsx` | Done |

## Database

Searwise shares Shakewise's Supabase project. Its migrations only **add** `food_` tables, with one exception: `006` adds a nullable `product` column to Shakewise's `subscriptions` table, so each subscription says which app it's for. They reuse Shakewise's `venues` table and `my_venue()` check, so an account can only see and write its own venues' rows.

| File | What it adds |
| --- | --- |
| `supabase/001_food_ingredients_and_dishes.sql` | `food_ingredients`, `food_dishes`, with row-level security |
| `supabase/002_food_dishes_sold.sql` | `sold` on `food_dishes`: plates sold, for the menu check-up |
| `supabase/003_food_invoice_scans.sql` | `food_invoice_scans`: one row per invoice read, for the 30-a-day limit. Only the server writes it |
| `supabase/005_food_matrix.sql` | `matrix` on `food_dishes`: each dish's allergens, description and front-of-house note (an object, kept small) |
| `supabase/004_food_inventory.sql` | `area` on `food_ingredients`; `food_counts` (each count, with prices as they were that day); `food_deliveries` (what came in on scanned invoices) |
| `supabase/007_food_notes.sql` | `food_notes`: Mise notes (text, to-do or idea, done), one list per venue |
| `supabase/006_billing.sql` | `product` on `subscriptions` (`searwise`, `shakewise`, `bundle`; empty means Shakewise); `searwise_inventory_allowed(venue)`; saving counts and deliveries needs Searwise Pro once billing starts (the same `app_settings` switch as Shakewise) |
| `supabase/014_food_count_prep.sql` | `prep` on `food_counts`: sub-recipe batches counted, with what was in each batch that day (a list, at most 300) |
| `supabase/015_food_menu_lists.sql` | `course` (starter, main, side, dessert) and `signature` on `food_dishes`, for the menu check-up's lists |

Run each file once in Supabase (SQL Editor → New query → paste → Run) before the code that uses it goes live. Each is safe to run twice.

For local development, put the same two public keys Shakewise uses in `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
```

Without them the calculators still work and the sign-in button is hidden.

Invoice scanning also needs two **secret** keys. They are read only on the server and must never start with `NEXT_PUBLIC_`:

```
SUPABASE_SECRET_KEY=sb_secret_...   # Supabase → Project Settings → API Keys → Secret keys
ANTHROPIC_API_KEY=sk-ant-...        # console.anthropic.com → API Keys (about 4¢ per invoice)
```

Without them, Scan an invoice says it isn't set up yet, and the sample invoice still works.

Payments use the same Stripe account as Shakewise. Shakewise's Stripe webhook records every subscription (with its `product` from the subscription's metadata), so Searwise needs no webhook of its own:

```
STRIPE_SECRET_KEY=sk_...              # secret: Stripe → Developers → API keys (same as Shakewise)
STRIPE_SEARWISE_PRICE_ID=price_...    # "Searwise Pro", $49/month
STRIPE_BUNDLE_PRICE_ID=price_...      # "Searwise + Shakewise Pro", $69/month (Shakewise needs it too)
NEXT_PUBLIC_BILLING_STARTS=2027-01-01T05:00:00Z   # or NEXT_PUBLIC_BILLING_ENABLED=true
```

Before billing starts, try the paid screens in your own browser with `?billing=preview` (and `?billing=off` to stop).

## How I built this

I build Searwise with Claude Code. I decide what each feature and test must prove, then check the results before anything ships.

## How it's tested

**529 automated test runs** on every push and pull request: 243 unit tests, plus 143 end-to-end tests run on both desktop and phone screens.

The costing math decides real menu prices, so it is tested first and hardest.

| Layer | What it checks | Tool | Count |
| --- | --- | --- | --- |
| Unit | Every costing function against answers worked out by hand: unit conversions, yield %, sub-recipes that nest, loops that must be refused, rounding of suggested prices, menu engineering groups. Price-list rules (the same ones the database enforces), dishes linked to the price list repricing, and falling back when an ingredient is deleted. Saved sub-recipes: cost per fl oz or cup, nesting, a butter price change reaching the plate, loops, deleted or unsized sub-recipes, volume used by weight. The menu check-up's order, fixes, averages and groups. Invoice lines: catch weight, credits, free goods, non-food, missing packs, repeated lines, unit spellings, matching by name and price, never overwriting an ingredient bought another way, and the price rises and dishes the sample invoice moves. Inventory: on hand, value by category, the count sheet's area order, Received from deliveries, order list rounding, usage between counts, expected use through yield and sub-recipes, and variance | Playwright test runner, no browser | 251 |
| End-to-end, desktop | A cook's real flows: the example plate, changing a yield, building a plate from blank, signing in with the emailed code, building a price list as a guest, adding, editing and removing ingredients signed in, a dish repricing when an ingredient's price changes, saving and reopening dishes, guest work moving into the account, building a sauce and using it in a plate, a sauce price change reaching the menu check-up, plates sold sorting dishes into Stars and Dogs, scanning an invoice (with the AI mocked) through review, fixes and save, a photo shrunk before upload, files that are too big, a lost connection, the sample invoice signed out, and the API refusing anyone not signed in, a first count and its order list, a second count with deliveries and plates sold showing what went missing, opening and deleting old counts, and an invoice logging what came in, bringing in an inventory from Excel, a Google Sheets link and a PDF read by the AI (matching, fixing and unticking lines, a missing date), files it can't use, downloading a count as Excel and PDF and reading the files back, copying it into a new Google Sheet, and the import endpoints refusing anyone not signed in. The food matrix: allergens suggested under a saved plate and confirmed, the matrix grid with suggested and checked dishes, checking a dish there, what the printer sees, the PDF, and a recheck after a new ingredient | Playwright, Chromium | 143 |
| End-to-end, phone | The same flows on a phone-sized screen (Pixel 7) | Playwright, Chromium | 143 |
| Database rules | Runs the migrations twice on a local Postgres and acts as two signed-in users: nobody sees or changes another account's ingredients or dishes, nobody writes into someone else's venue, impossible values (a 150% yield, a made-up unit, negative plates sold) are refused, nobody can write or delete their own invoice-scan log to get around the daily limit, counts and deliveries stay in their own venue, a dish's food matrix must be a small object, a count's prep must be a list, a dish's course must be a real one, signed-out visitors get nothing | `supabase/tests/food_access.sql` | 1 script |
| Static | Lint and the TypeScript check in the production build | ESLint, TypeScript | — |

Testing choices:

- **Known answers, not snapshots.** Each expected number is worked out in the test's comments (e.g. $85 for 10 lb of salmon at 62% yield is $13.71 per usable lb, so a 6 oz portion is $5.14). A changed answer means a wrong price on a real menu.
- **Errors are tested as behavior.** Weight-to-volume conversions, losses larger than the purchase, and sub-recipes that use themselves must show a clear message instead of a wrong number.
- **Stable selectors.** Screen tests find elements by `data-testid` and accessible roles, not CSS classes, so a restyle doesn't break them.
- **Signed-in flows without a real inbox or database.** The test server runs against a stand-in Supabase project, and every call is answered in the browser with fakes (`tests/helpers.ts`, ported from Shakewise). Tests check what would have been sent, e.g. that a new ingredient goes to the open venue. The real database rules are tested separately on Postgres.
- **Tests run beside the dev server.** Tests start their own server on port 3100 with their own build folder, so `npm run dev` can keep running.
- **Wait for the page before clicking.** Adding the Ingredients tab made the page a little slower to become interactive, and two phone tests started clicking a tab before React was listening. Same lesson as Shakewise: every test waits for `data-hydrated="true"` first. Caught by running the suite three times from a cold start before shipping.
- **The AI is never called in tests.** The invoice tests answer `/api/invoices/read` with what the reader returns, and the reading rules (`src/lib/invoice.ts`) are plain functions tested on their own. A fake read can't drift from a real one because the server runs every read through the same cleaner.
- **A test that caught a rounding error.** Counts first rounded packs to 4 places, so a third of a case of romaine was worth 0.3333 of its price and a 14.07 lb gap showed as 14.06 lb. Values now use the exact amount and only the screen rounds.
- **A test that caught a duplicate.** "Hellmann's Mayo 4/1 GAL" and "Hellmanns mayo" didn't compare equal, because gallon packs weren't stripped from names, so the same product would have been added twice. Found by a unit test before any screen was built.
- **A test that caught a bad message.** A sauce that uses itself through another sauce showed "has a line that can't be costed" instead of naming the loop. The unit test for it failed, and the fix passes the loop message up. Explaining what to fix is part of the behavior.
- **Files are checked by reading them back.** The Excel writer has no library behind it (an .xlsx is a zip of XML), so every test reads the file it wrote with the same reader the import uses, and a test download is opened again, cell by cell. While building it, the file was also opened in LibreOffice, which recomputed the SUM total to the same cents.
- **Allergen words are tested both ways.** Each allergen has names that must be found (soy sauce is wheat; Caesar dressing is fish, eggs and milk) and look-alikes that must not be (eggplant, nutmeg, butternut squash, coconut milk, water chestnuts, ginger ale, gluten-free bread). A missed allergen and a false one are both wrong answers on a printed matrix.
- **Only what the chef confirmed is printed.** Suggestions show as ●? on screen and never reach the printout; the print test checks what a printer sees (the app hidden, white paper, checked dishes only).
- **Checked against real restaurant sheets.** Before shipping, the importer was run on three real monthly inventory workbooks from restaurant groups (kept private, not in this repo). They had two-row headers, weekly received and usage columns, an ACTUAL count sometimes left blank, two category columns and a tab per month, and the first version read the wrong tab and the wrong count column. `tests/fixtures/kitchen-monthly.xlsx` copies that layout with made-up items, so the fix stays tested.
- **Real files, made by a script.** `tests/fixtures/make-fixtures.py` builds the Excel, LibreOffice, .xls and Google Sheets CSV files the import tests read, so the fixtures can be remade and reviewed.
- **CI on every push.** GitHub Actions runs lint, the production build, unit tests, then the end-to-end tests against the production build. A failed run uploads the Playwright report.

## Run it

```bash
npm install
npm run dev          # http://localhost:3001 (Shakewise keeps 3000, so both can run at once)
```

## Test it

```bash
npx playwright install chromium   # first time only
npm run test:unit                 # costing engine
npm run test:e2e                  # screens in desktop Chrome
npx playwright test --project=phone
npm run test:ui                   # Playwright's visual test runner
npm run lint
```

## Kitchen terms

- **AP (as purchased):** what you buy, e.g. a 10 lb whole salmon.
- **EP (edible portion):** what's left after trim and cooking.
- **Yield %:** EP ÷ AP. Real cost per usable lb = invoice price ÷ (pack size × yield).
- **Menu engineering:** popular = at least 70% of an even share of plates sold; high margin = at or above the average margin per plate sold. Star, Plowhorse, Puzzle, Dog.

## Stack

Next.js 16, React 19, TypeScript, Tailwind CSS 4, Playwright, GitHub Actions.
