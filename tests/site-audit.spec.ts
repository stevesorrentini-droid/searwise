import { test, expect } from '@playwright/test';
import { openApp, signInAs, mockTable } from './helpers';

// The homepage as a visitor meets it: who it's for, what Pro costs and how to start, who's behind
// it, and the pages it links to (pricing, about, the MarketMan comparison, privacy).

test.describe('Homepage for a first-time visitor', () => {
  test('names who it is for, has one headline, and two clear ways to start', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('What does your plate really cost?');
    await expect(page.locator('header#top').getByText('Searwise · free food cost calculator for restaurants and chefs')).toBeVisible();
    await expect(page.getByTestId('hero-start-free')).toHaveAttribute('href', '#calculator');
    await expect(page.getByTestId('hero-see-pro')).toHaveText('See Pro, $49/month');
  });

  test('See Pro goes to the pricing cards: Free at $0, Pro at $49 a month with the trial', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('hero-see-pro').click();
    await expect(page.getByTestId('pricing')).toBeInViewport();
    await expect(page.getByTestId('pricing-free')).toContainText('$0');
    await expect(page.getByTestId('pricing-pro-price')).toHaveText('$49/month per venue');
    await expect(page.getByTestId('pricing-pro')).toContainText('30-day free trial, cancel anytime');
    await expect(page.getByTestId('pricing-pro')).toContainText('$69/month per venue');
    await expect(page.getByTestId('not-for')).toContainText('Built for single-venue restaurants and kitchens.');
  });

  test('the three jobs with their pictures, the questions and the founder; no quotes until there are real ones', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('job-price-the-menu')).toContainText('Price the menu at your target food cost');
    await expect(page.getByTestId('job-count-by-voice')).toContainText('Count the walk-in by voice');
    await expect(page.getByTestId('job-see-whats-missing')).toContainText("See what's missing against your sales reports");
    for (const img of await page.getByTestId('jobs').locator('img').all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }
    await expect(page.getByTestId('faq').locator('details')).toHaveCount(8);
    await expect(page.getByTestId('founder')).toContainText('Run by Steven Sorrentini');
    await expect(page.getByTestId('quotes')).toHaveCount(0);
  });

  test('the footer links to pricing, about, the MarketMan comparison and privacy', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('pricing-link')).toHaveAttribute('href', '/pricing');
    await expect(page.getByTestId('footer-about-link')).toHaveAttribute('href', '/about');
    await expect(page.getByTestId('vs-marketman-link')).toHaveAttribute('href', '/vs/marketman');
    await expect(page.getByTestId('privacy-link')).toHaveAttribute('href', '/privacy');
  });
});

test.describe('Starting Pro from the pricing card', () => {
  test('signed out: the card asks for an email right there', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('pricing-pro-cta').click();
    await expect(page.getByTestId('pricing-pro')).toContainText('we email you a code');
  });

  test('signed in: the marketing sections step aside for the app', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    for (const t of ['food_ingredients', 'food_dishes'] as const) await mockTable(page, t, []);
    await openApp(page);
    await expect(page.getByTestId('hero-ctas')).toHaveCount(0);
    await expect(page.getByTestId('pricing')).toHaveCount(0);
    await expect(page.getByTestId('pricing-link')).toBeVisible();
  });
});

test.describe('Pages linked from the homepage', () => {
  test('/pricing: the cards, the plans line by line, and the questions', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page).toHaveTitle('Pricing: free food cost calculator and Pro plan · Searwise');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pricing');
    await expect(page.getByTestId('plans-table')).toContainText('Inventory counts by voice');
    await expect(page.getByTestId('plans-table')).toContainText('$49/month per venue');
    await expect(page.getByTestId('faq')).toBeVisible();
  });

  test('/vs/marketman: an honest side by side, dated, linking to its source', async ({ page }) => {
    await page.goto('/vs/marketman');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Searwise vs MarketMan');
    await expect(page.getByTestId('vs-table')).toContainText('Starter $249/month');
    await expect(page.getByRole('heading', { name: 'When is MarketMan the better fit?' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'its pricing page' })).toHaveAttribute('href', 'https://www.marketman.com/pricing');
    await expect(page.getByText('Searwise Pro is $49 × 12 = $588 a year', { exact: false })).toBeVisible();
  });

  test('/about: who runs it and why', async ({ page }) => {
    await page.goto('/about');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About Searwise');
    await expect(page.getByTestId('founder')).toContainText('Run by Steven Sorrentini');
  });

  test('/privacy: what is collected, who helps run it, and how to delete an account', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page).toHaveTitle('Privacy policy: what Searwise keeps and why');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy');
    await expect(page.getByText("Anthropic doesn't use this data to train its models", { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: 'stevesorrentini@gmail.com' }).first()).toHaveAttribute('href', /Delete%20my%20Searwise%20account/);
  });

  test('the sitemap lists the new pages, and llms.txt describes the product', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    for (const path of ['/pricing', '/vs/marketman', '/about', '/privacy']) expect(sitemap).toContain(`https://www.searwise.app${path}`);
    const llms = await request.get('/llms.txt');
    expect(llms.status()).toBe(200);
    expect(await llms.text()).toContain('Searwise Pro: $49/month per venue');
  });
});
