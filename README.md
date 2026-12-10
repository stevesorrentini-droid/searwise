# Searwise

[![Tests](https://github.com/stevesorrentini-droid/searwise/actions/workflows/tests.yml/badge.svg)](https://github.com/stevesorrentini-droid/searwise/actions/workflows/tests.yml)

**Know what every plate costs.** Plate costing for kitchens, and a sister app to [Shakewise](https://www.shakewise.app).

The free calculator costs any dish from what you pay for each ingredient, takes trim and cooking loss into account, and tells you the menu price that hits your target food cost %. No login needed.

Built and tested by [Steven Sorrentini](https://github.com/stevesorrentini-droid): QA and test automation, with a background running hospitality operations.

## What's in v0.1

| Area | Where | Status |
| --- | --- | --- |
| Costing engine: units, yield and trim, recipes, nested sub-recipes, pricing, menu engineering | `src/lib/costing.ts` | Done, 31 unit tests |
| Plate cost calculator (free, no login) | `src/components/PlateCalculator.tsx` | Done |
| Yield test calculator (free, no login) | `src/components/YieldCalculator.tsx` | Done |
| Sub-recipe screens, menu check-up screen | — | Engine ready, screens next |
| Sign-in, saving, payments, analytics | — | Planned |

## How it's tested

The costing math decides real menu prices, so it is tested first and hardest.

| Layer | What it checks | Tool | Count |
| --- | --- | --- | --- |
| Unit | Every costing function against answers worked out by hand: unit conversions, yield %, sub-recipes that nest, loops that must be refused, rounding of suggested prices, menu engineering groups | Playwright test runner, no browser | 31 |
| End-to-end, desktop | A cook's real flows: the example plate, changing a yield, building a plate from blank, adding and removing ingredients, errors shown in plain words | Playwright, Chromium | 11 |
| End-to-end, phone | The same flows on a phone-sized screen (Pixel 7) | Playwright, Chromium | 11 |
| Static | Lint and the TypeScript check in the production build | ESLint, TypeScript | — |

Testing choices:

- **Known answers, not snapshots.** Each expected number is worked out in the test's comments (e.g. $85 for 10 lb of salmon at 62% yield is $13.71 per usable lb, so a 6 oz portion is $5.14). A changed answer means a wrong price on a real menu.
- **Errors are tested as behavior.** Weight-to-volume conversions, losses larger than the purchase, and sub-recipes that use themselves must show a clear message instead of a wrong number.
- **Stable selectors.** Screen tests find elements by `data-testid` and accessible roles, not CSS classes, so a restyle doesn't break them.
- **CI on every push.** GitHub Actions runs lint, the production build, unit tests, then the end-to-end tests against the production build. A failed run uploads the Playwright report.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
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
