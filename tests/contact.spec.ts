import { test, expect, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs } from './helpers';

/**
 * Contact, at the top and the bottom of the page: a note with an email to reply to, sent to Steven.
 * Searwise has no mail sending of its own, so it posts to Shakewise's contact endpoint.
 */

async function mockFeedback(page: Page, reply: { status?: number; json: unknown } = { json: { ok: true } }) {
  const sent: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
  await page.route('**/api/feedback', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204 });
    sent.push({ url: r.request().url(), body: r.request().postDataJSON(), auth: r.request().headers()['authorization'] ?? null });
    return r.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  return sent;
}

test.describe('Contact', () => {
  test('from the top: a name, an email to reply to and a message, sent to Shakewise\'s contact endpoint', async ({ page }) => {
    const sent = await mockFeedback(page);
    await openApp(page);
    await page.getByTestId('contact-open-top').click();
    await expect(page.getByTestId('contact-dialog')).toContainText('Contact Searwise');
    await expect(page.getByTestId('contact-name')).toBeFocused();

    await page.getByTestId('contact-message').fill('Can I get a demo for my kitchen?');
    // No reply address yet: it can't be sent.
    await expect(page.getByTestId('contact-send')).toBeDisabled();
    await page.getByTestId('contact-email').fill('not an email');
    await expect(page.getByTestId('contact-send')).toBeDisabled();
    await page.getByTestId('contact-email').fill('lou@kitchen.co');
    await page.getByTestId('contact-name').fill('Lou');
    await page.getByTestId('contact-send').click();

    await expect(page.getByTestId('contact-thanks')).toHaveText('Sent. Steven will reply to lou@kitchen.co soon.');
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://www.shakewise.app/api/feedback');
    expect(sent[0].body).toMatchObject({ kind: 'contact', name: 'Lou', email: 'lou@kitchen.co', message: 'Can I get a demo for my kitchen?', website: '' });
    expect(sent[0].auth).toBeNull();
  });

  test('from the bottom too, and a problem sending says why', async ({ page }) => {
    await mockFeedback(page, { status: 429, json: { error: "That's plenty for today. Thank you! Send more tomorrow." } });
    await openApp(page);
    await page.getByTestId('contact-open-bottom').click();
    await page.getByTestId('contact-email').fill('lou@kitchen.co');
    await page.getByTestId('contact-message').fill('Hello');
    await page.getByTestId('contact-send').click();
    await expect(page.getByTestId('contact-error')).toHaveText("That's plenty for today. Thank you! Send more tomorrow.");
    await expect(page.getByTestId('contact-message')).toHaveValue('Hello');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('contact-dialog')).toHaveCount(0);
  });

  test('signed in: no email box, the account’s email is used', async ({ page }) => {
    const sent = await mockFeedback(page);
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    await mockTable(page, 'food_dishes', []);
    await openApp(page);
    await page.getByTestId('contact-open-top').click();
    await expect(page.getByTestId('contact-email')).toHaveCount(0);
    await page.getByTestId('contact-message').fill('Question about Pro');
    await page.getByTestId('contact-send').click();
    await expect(page.getByTestId('contact-thanks')).toContainText('your account email');
    expect(sent[0].auth).toMatch(/^Bearer .+/);
    expect(sent[0].body.email).toBeUndefined();
  });
});
