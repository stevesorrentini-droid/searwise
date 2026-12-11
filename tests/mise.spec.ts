import { expect, test, type Page } from '@playwright/test';
import { mockTable, openApp, signInAs, TEST_VENUE } from './helpers';

type MicModel = 'chrome' | 'iphone' | 'dead';

/**
 * A stand-in for the phone's speech-to-text. Each start "hears" the next list of phrases, reported
 * Chrome-style (every result so far, each time). One session holds the mic at a time, and a start
 * while another holds it hears nothing. The mic only turns on during a tap.
 * - chrome: stop() and abort() end a session shortly after.
 * - iphone (what Steven's iPhone does, as best we can tell): a "keep listening" session never lets
 *   go of the mic once started, even when stopped; a one-stretch session ends by itself after a pause.
 * - dead: the mic never comes on, and the recognizer never says anything.
 */
async function fakeMicrophone(page: Page, sessions: string[][], model: MicModel = 'chrome') {
  await page.addInitScript(
    ([queue, model]) => {
      const w = window as unknown as { micHolder?: unknown; SpeechRecognition: unknown; webkitSpeechRecognition: unknown };
      class FakeRecognition {
        continuous = false;
        interimResults = false;
        lang = '';
        onresult: ((e: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        onstart: (() => void) | null = null;
        private timers: number[] = [];
        private running = false;
        private ending = false;
        start() {
          if (this.running) throw new DOMException('already started', 'InvalidStateError');
          this.running = true;
          if (model === 'dead') return;
          if (!navigator.userActivation.isActive) {
            this.later(() => this.onerror?.({ error: 'not-allowed' }), 20);
            this.later(() => this.end(), 30);
            return;
          }
          if (w.micHolder && w.micHolder !== this) return; // someone else has the mic: hears nothing
          w.micHolder = this;
          this.later(() => this.onstart?.(), 10);
          const phrases = queue.shift() ?? [];
          const results: { isFinal: boolean; 0: { transcript: string } }[] = [];
          phrases.forEach((p, i) =>
            this.later(() => {
              results.push({ isFinal: true, 0: { transcript: p } });
              this.onresult?.({ resultIndex: i, results: [...results] });
            }, 40 * (i + 1)),
          );
          // One stretch: ends by itself after a pause.
          if (!this.continuous) this.later(() => this.end(), 40 * phrases.length + 250);
        }
        private later(fn: () => void, ms: number) {
          this.timers.push(window.setTimeout(fn, ms));
        }
        private end() {
          if (!this.running) return;
          this.running = false;
          this.ending = false;
          if (w.micHolder === this) w.micHolder = undefined;
          this.onend?.();
        }
        private stopping(ms: number) {
          if (!this.running || this.ending) return;
          // iPhone: once "keep listening" has started, it never lets go.
          if (model === 'iphone' && this.continuous) return;
          this.ending = true;
          window.setTimeout(() => this.end(), ms);
        }
        stop() {
          this.stopping(300);
        }
        abort() {
          if (!(model === 'iphone' && this.continuous)) {
            this.timers.forEach((t) => clearTimeout(t));
            this.timers = [];
          }
          this.stopping(100);
        }
      }
      w.SpeechRecognition = FakeRecognition;
      w.webkitSpeechRecognition = FakeRecognition;
    },
    [sessions, model] as const,
  );
}

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';

async function openMise(page: Page) {
  await openApp(page);
  await page.getByRole('tab', { name: 'Mise' }).click();
  await expect(page.getByRole('heading', { name: 'Mise' })).toBeVisible();
}

const texts = (page: Page) => page.getByTestId('mise-text').allTextContents();

test.describe('Mise', () => {
  test('talk into it: each thing said becomes a to-do or an idea', async ({ page }) => {
    await fakeMicrophone(page, [['order more shallots next note', 'halibut special with brown butter and capers']]);
    await openMise(page);
    await page.getByTestId('mise-mic').click();
    await expect(page.getByTestId('mise-status')).toHaveText('Listening… tap to stop.');
    await expect(page.getByTestId('mise-draft')).toHaveValue('order more shallots next note halibut special with brown butter and capers');
    await page.getByTestId('mise-save').click();
    await expect(page.getByTestId('mise-status')).toHaveText('Tap the mic and talk, or type below.');
    await expect(page.getByTestId('mise-draft')).toHaveValue('');

    expect(await texts(page)).toEqual(['Order more shallots', 'Halibut special with brown butter and capers']);
    await expect(page.getByTestId('mise-note').first()).toHaveAttribute('data-kind', 'todo');
    await expect(page.getByTestId('mise-note').last()).toHaveAttribute('data-kind', 'idea');
    await expect(page.getByTestId('mise-filter-todo')).toHaveText('To do (1)');
    await expect(page.getByTestId('mise-filter-idea')).toHaveText('Ideas (1)');
  });

  test('talk, save, then talk and save again: the mic works every time', async ({ page }) => {
    await fakeMicrophone(page, [['order lemons'], ['burger night on Mondays'], ['call the fish guy']]);
    await openMise(page);
    for (const [said, total] of [
      ['order lemons', 1],
      ['burger night on Mondays', 2],
      ['call the fish guy', 3],
    ] as const) {
      await page.getByTestId('mise-mic').click();
      await expect(page.getByTestId('mise-draft')).toHaveValue(said);
      await expect(page.getByTestId('mise-mic-error')).toHaveCount(0);
      await page.getByTestId('mise-save').click();
      await expect(page.getByTestId('mise-note')).toHaveCount(total);
      await expect(page.getByTestId('mise-draft')).toHaveValue('');
    }
    // The stopped sessions ending late doesn't bring old words back or turn the mic on.
    await page.waitForTimeout(500);
    await expect(page.getByTestId('mise-draft')).toHaveValue('');
    await expect(page.getByTestId('mise-status')).toHaveText('Tap the mic and talk, or type below.');
    expect(await texts(page)).toEqual(['Call the fish guy', 'Order lemons', 'Burger night on Mondays']);
  });

  test('tap stop, then start again: new words go after the old ones', async ({ page }) => {
    await fakeMicrophone(page, [['order lemons'], ['and limes']]);
    await openMise(page);
    await page.getByTestId('mise-mic').click();
    await expect(page.getByTestId('mise-draft')).toHaveValue('order lemons');
    await page.getByTestId('mise-mic').click();
    await expect(page.getByTestId('mise-status')).toHaveText('Tap the mic and talk, or type below.');
    // Start again right away, before the stopped session has said it ended.
    await page.getByTestId('mise-mic').click();
    await expect(page.getByTestId('mise-draft')).toHaveValue('order lemons and limes');
    await page.waitForTimeout(500);
    await expect(page.getByTestId('mise-status')).toHaveText('Listening… tap to stop.');
    await expect(page.getByTestId('mise-mic-error')).toHaveCount(0);
  });

  test('?micdebug=1 shows each step the mic goes through', async ({ page }) => {
    await fakeMicrophone(page, [['order lemons']]);
    await openApp(page, '/?micdebug=1');
    await page.getByRole('tab', { name: 'Mise' }).click();
    await expect(page.getByTestId('mise-debug')).toContainText('Mic check · speech-to-text found');
    await page.getByTestId('mise-mic').click();
    await expect(page.getByTestId('mise-debug')).toContainText('tap: start');
    await expect(page.getByTestId('mise-debug')).toContainText('start() ok');
    await expect(page.getByTestId('mise-debug')).toContainText('"order lemons"');
  });

  test('before saving, each note shows To do or Idea, and a tap switches it', async ({ page }) => {
    await openMise(page);
    await expect(page.getByTestId('mise-preview')).toHaveCount(0);
    await page.getByTestId('mise-draft').fill("We're out of shallots next note let's add brussels sprouts with hot honey next note call the fish guy");
    const notes = page.getByTestId('mise-preview-note');
    await expect(notes).toHaveCount(3);
    await expect(notes.nth(0)).toHaveAttribute('data-kind', 'todo');
    await expect(notes.nth(0)).toContainText("We're out of shallots");
    await expect(notes.nth(1)).toHaveAttribute('data-kind', 'idea');
    await expect(notes.nth(1).getByTestId('mise-preview-kind')).toHaveText('✦ Idea');
    await expect(notes.nth(2)).toHaveAttribute('data-kind', 'todo');

    // The chef meant the sprouts as something to order: one tap.
    await notes.nth(1).getByTestId('mise-preview-kind').click();
    await expect(notes.nth(1)).toHaveAttribute('data-kind', 'todo');
    await expect(notes.nth(1).getByTestId('mise-preview-kind')).toHaveText('☐ To do');
    // Typing more keeps the switch.
    await page.getByTestId('mise-draft').press('End');
    await page.getByTestId('mise-draft').pressSequentially(' next note brunch special crab cake Benedict');
    await expect(notes).toHaveCount(4);
    await expect(notes.nth(1)).toHaveAttribute('data-kind', 'todo');
    await expect(notes.nth(3)).toHaveAttribute('data-kind', 'idea');

    await page.getByTestId('mise-save').click();
    await expect(page.getByTestId('mise-preview')).toHaveCount(0);
    await expect(page.getByTestId('mise-filter-todo')).toHaveText('To do (3)');
    await expect(page.getByTestId('mise-filter-idea')).toHaveText('Ideas (1)');
    await expect(page.getByTestId('mise-note').filter({ hasText: 'Let\'s add brussels sprouts' })).toHaveAttribute('data-kind', 'todo');
  });

  test('typed notes; check off, flip, edit, filter, copy and clear', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openMise(page);
    await expect(page.getByTestId('mise-empty')).toHaveText('Nothing here yet. Talk it out and it lands here.');
    await page.getByTestId('mise-draft').fill('Call Sysco about short ribs\nfix the lowboy door\nBurger night on Mondays');
    await page.getByTestId('mise-save').click();
    expect(await texts(page)).toEqual(['Call Sysco about short ribs', 'Fix the lowboy door', 'Burger night on Mondays']);

    // Copy the open to-dos, to text to the sous chef.
    await page.getByTestId('mise-copy').click();
    await expect(page.getByTestId('mise-copy')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('- Call Sysco about short ribs\n- Fix the lowboy door');

    // Done goes to the bottom, crossed out.
    await page.getByTestId('mise-done').first().check();
    expect(await texts(page)).toEqual(['Fix the lowboy door', 'Burger night on Mondays', 'Call Sysco about short ribs']);
    await expect(page.getByTestId('mise-note').last()).toHaveAttribute('data-done', 'true');
    await expect(page.getByTestId('mise-filter-todo')).toHaveText('To do (1)');

    // An idea can become a to-do.
    await page.getByTestId('mise-note').filter({ hasText: 'Burger night' }).getByTestId('mise-kind').click();
    await expect(page.getByTestId('mise-filter-todo')).toHaveText('To do (2)');

    // Edit.
    const lowboy = page.getByTestId('mise-note').filter({ hasText: 'Fix the lowboy door' });
    await lowboy.getByTestId('mise-edit').click();
    await page.getByTestId('mise-edit-text').fill('Fix the lowboy door (station 3)');
    await page.getByTestId('mise-edit-save').click();
    await expect(page.getByTestId('mise-text').filter({ hasText: 'station 3' })).toBeVisible();

    // Filters.
    await page.getByTestId('mise-filter-idea').click();
    await expect(page.getByTestId('mise-empty')).toHaveText('No ideas yet.');
    await page.getByTestId('mise-filter-all').click();

    // Clear done, and delete.
    await page.getByTestId('mise-clear-done').click();
    await expect(page.getByTestId('mise-note')).toHaveCount(2);
    await page.getByTestId('mise-note').first().getByTestId('mise-delete').click();
    await expect(page.getByTestId('mise-note')).toHaveCount(1);
  });

  test('signed out, notes stay in the tab, through a reload', async ({ page }) => {
    await openMise(page);
    await expect(page.getByTestId('mise-guest')).toContainText('Notes stay in this tab until you sign in.');
    await page.getByTestId('mise-draft').fill('Order lemons');
    await page.getByTestId('mise-save').click();
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Mise' }).click();
    expect(await texts(page)).toEqual(['Order lemons']);
  });

  test('no speech-to-text in this browser: type, or use the keyboard mic', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      delete w.SpeechRecognition;
      delete w.webkitSpeechRecognition;
    });
    await openMise(page);
    await expect(page.getByTestId('mise-mic')).toHaveCount(0);
    await expect(page.getByTestId('mise-status')).toHaveText("Type below, or use your keyboard's mic.");
  });

  test('signed in: notes are saved to the venue, and changes go to the database', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await mockTable(page, 'food_ingredients', []);
    await mockTable(page, 'food_dishes', []);
    const rows: Record<string, unknown>[] = [
      { id: '00000000-0000-4000-8000-0000000000a1', venue_id: TEST_VENUE.id, body: 'Thaw pork shoulder', kind: 'todo', done: false, created_at: '2026-12-09T10:00:00Z' },
    ];
    const sent = await mockTable(page, 'food_notes', rows);
    await openMise(page);
    expect(await texts(page)).toEqual(['Thaw pork shoulder']);
    await expect(page.getByTestId('mise-guest')).toHaveCount(0);

    await page.getByTestId('mise-draft').fill('Idea: smoked trout dip for the bar menu');
    await page.getByTestId('mise-save').click();
    await expect.poll(() => rows.length).toBe(2);
    expect(rows[1]).toMatchObject({ venue_id: TEST_VENUE.id, body: 'Smoked trout dip for the bar menu', kind: 'idea', done: false });

    await page.getByTestId('mise-done').check();
    await expect.poll(() => rows[0].done).toBe(true);

    await page.getByTestId('mise-clear-done').click();
    await expect.poll(() => rows.map((r) => r.body)).toEqual(['Smoked trout dip for the bar menu']);
    expect(sent.some((s) => s.method === 'DELETE')).toBe(true);

    // What's saved comes back after a reload.
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByRole('tab', { name: 'Mise' }).click();
    expect(await texts(page)).toEqual(['Smoked trout dip for the bar menu']);
  });
});

test.describe('Mise on iPhone', () => {
  test.use({ userAgent: IPHONE_UA });

  test("the mic opens the keyboard on the box, for the keyboard's own mic, every time", async ({ page }) => {
    await fakeMicrophone(page, [['order lemons']], 'iphone');
    await page.addInitScript(() => {
      const w = window as unknown as { made: number; webkitSpeechRecognition: new () => unknown; SpeechRecognition: unknown };
      w.made = 0;
      const Real = w.webkitSpeechRecognition;
      const Counting = function (this: unknown) {
        w.made++;
        return new Real();
      } as unknown as new () => unknown;
      w.webkitSpeechRecognition = Counting;
      w.SpeechRecognition = Counting;
    });
    await openMise(page);
    await expect(page.getByTestId('mise-status')).toHaveText('Tap the mic, then 🎤 on your keyboard, and talk. Or type below.');
    for (const [said, total] of [
      ['order lemons', 1],
      ['call the fish guy', 2],
      ['burger night on Mondays', 3],
    ] as const) {
      await page.getByTestId('mise-mic').click();
      await expect(page.getByTestId('mise-draft')).toBeFocused();
      await expect(page.getByTestId('mise-status')).toContainText('Now tap 🎤 on your keyboard and talk.');
      // What the keyboard's dictation types into the box.
      await page.keyboard.type(said);
      await page.getByTestId('mise-save').click();
      await expect(page.getByTestId('mise-note')).toHaveCount(total);
    }
    // Safari's own speech-to-text is never used on iPhone.
    expect(await page.evaluate(() => (window as unknown as { made: number }).made)).toBe(0);
    await expect(page.getByTestId('mise-mic-error')).toHaveCount(0);
  });

  test('the mic adds after what is already in the box', async ({ page }) => {
    await openMise(page);
    await page.getByTestId('mise-draft').fill('Order lemons');
    await page.getByTestId('mise-draft').blur();
    await page.getByTestId('mise-mic').click();
    await page.keyboard.type(' and limes');
    await expect(page.getByTestId('mise-draft')).toHaveValue('Order lemons and limes');
  });
});

test.describe('Mise in Safari on a Mac', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15',
  });

  test('each tap takes one stretch of speech in a fresh recognizer, and it works every time', async ({ page }) => {
    await fakeMicrophone(page, [['order lemons'], ['burger night on Mondays'], ['call the fish guy']], 'iphone');
    await openMise(page);
    for (const [said, total] of [
      ['order lemons', 1],
      ['burger night on Mondays', 2],
      ['call the fish guy', 3],
    ] as const) {
      await page.getByTestId('mise-mic').click();
      await expect(page.getByTestId('mise-status')).toContainText('it stops when you pause');
      await expect(page.getByTestId('mise-draft')).toHaveValue(said);
      await expect(page.getByTestId('mise-status')).toHaveText('Tap the mic and talk, or type below.');
      await page.getByTestId('mise-save').click();
      await expect(page.getByTestId('mise-note')).toHaveCount(total);
    }
  });

  test("a mic that never comes on says so", async ({ page }) => {
    await fakeMicrophone(page, [['order lemons']], 'dead');
    await openMise(page);
    await page.getByTestId('mise-mic').click();
    await expect(page.getByTestId('mise-mic-error')).toContainText("The mic didn't come on.", { timeout: 9000 });
    await expect(page.getByTestId('mise-status')).toHaveText('Tap the mic and talk, or type below.');
  });
});
