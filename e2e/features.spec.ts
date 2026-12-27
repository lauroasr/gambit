import { type Browser, type Page, expect, test } from '@playwright/test';
import pkg from '../package.json' with { type: 'json' };
import { Table } from './table';

/** Opens a stored game for two on this device. */
const openGame = async (page: Page, moves: string, extra: object = {}): Promise<Table> => {
  const table = new Table(page);
  await page.goto('./');
  const save = { local: { mode: { kind: 'local' }, moves: moves.split(' '), ...extra } };
  await page.evaluate((s) => localStorage.setItem('gambit.save', JSON.stringify(s)), save);
  await page.reload();
  await page.locator('#resumes button').click();
  await table.ready();
  return table;
};
const pick = (page: Page, panel: string, text: string): Promise<void> =>
  page.locator(`${panel} label`, { hasText: text }).click();

test('says why the king may not enter an attacked square', async ({ page }) => {
  const table = await openGame(page, 'e2e4 a7a6 e1e2 a6a5 e2e3 a5a4 e3d4 b7b6');
  const caption = page.locator('#caption');
  await table.tap('d4', 0.6);
  await expect(caption).toContainText('Attacked, not allowed');
  await table.tap('c5');
  await expect(caption).toContainText('The pawn on b6 attacks that square.');
  // The king stays in hand and can still go elsewhere.
  await table.tap('d5');
  await expect.poll(async () => (await table.moves()).at(-1)).toBe('d4d5');
  expect(table.errors).toEqual([]);
});

test('ends the game when the time is up, and tells how long it took', async ({ page }) => {
  const rules = { limit: 300_000, tips: true };
  await openGame(page, 'e2e4 e7e5 g1f3', { rules, times: [0, 1000, 60_000], elapsed: 295_000 });
  await expect(page.locator('#player-bottom time')).toHaveClass(/low/);
  await expect(page.locator('#result')).toContainText('Black ran out of time.');
  await expect(page.locator('#result')).toContainText('Gold wins');
  await expect(page.locator('#result')).toContainText('Game time: 6:00.');
  await page.locator('#result-look').click();
  await expect(page.locator('#player-bottom time')).toHaveText('0:00');
});

test('ends the game when a single turn takes too long', async ({ page }) => {
  const rules = { limit: 600_000, turnLimit: 30_000, tips: true };
  await openGame(page, 'e2e4 e7e5', { rules, times: [0, 1000], elapsed: 23_000 });
  await expect(page.locator('#player-bottom .turn')).toHaveText(/^0:0\d$/);
  await expect(page.locator('#player-bottom .turn')).toHaveClass(/low/);
  await expect(page.locator('#player-top .turn')).toBeHidden();
  await expect(page.locator('#player-bottom time')).toHaveText(/^9:3\d$/);
  await expect(page.locator('#result')).toContainText('Gold ran out of time.');
});

test('the clock rests while the computer is out of order, so its game is not lost', async ({ page }) => {
  await page.route(/worker/, (route) => route.abort());
  await page.goto('./');
  const rules = { limit: 0, turnLimit: 15_000, tips: true };
  const ai = { mode: { kind: 'ai', level: 'easy', human: 'w' }, moves: ['e2e4'], rules, times: [0], elapsed: 9000 };
  await page.evaluate((save) => localStorage.setItem('gambit.save', JSON.stringify(save)), { ai });
  await page.reload();
  await page.locator('#resumes button').click();
  await expect(page.locator('#caption')).toContainText('The computer did not load');
  await page.waitForTimeout(8000);
  await expect(page.locator('#caption')).toContainText('The computer did not load');
  await expect(page.locator('#result')).toBeHidden();
});

test('the time for each turn is chosen in the menu, remembered, and starts afresh with every move', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await page.locator('#go-local').click();
  await page.locator('#rules label', { hasText: /^2m$/ }).click();
  await expect(page.locator('#turn-note')).toContainText('2 minutes');
  await page.locator('#start-local').click();
  await expect(page.locator('#caption')).toContainText('Whoever takes longer than 2 minutes');
  await table.play('e2', 'e4');
  await expect(page.locator('.player.active .turn')).toHaveText(/^1:5\d$/);
  await table.play('e7', 'e5');
  await expect(page.locator('.player.active .turn')).toHaveText(/^(2:00|1:5[5-9])$/);
  await page.reload();
  await expect(page.locator('input[name="turn-limit"][value="120"]')).toBeChecked();
  expect(table.errors).toEqual([]);
});

test('counts time without a limit, and keeps it when the game is resumed', async ({ page }) => {
  await openGame(page, 'e2e4 e7e5', { times: [0, 61_000], elapsed: 30_000 });
  await expect(page.locator('#player-top time')).toHaveText('1:01');
  await expect(page.locator('#player-bottom time')).toHaveText(/^0:3\d$/);
  await page.locator('#to-menu').click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gambit.save') ?? '{}').local);
  expect(saved.times).toEqual([0, 61_000]);
  expect(saved.elapsed).toBeGreaterThan(30_000);
});

test('the owner can turn the danger tips off, before and during a game', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await page.locator('#go-local').click();
  await page.locator('#rules .switch').click();
  await page.locator('#start-local').click();
  await table.play('e2', 'e4');
  await table.play('d7', 'd5');
  await table.ready();
  await page.waitForTimeout(400);
  const caption = page.locator('#caption');
  await table.tap('d1', 0.6);
  await expect(caption).toContainText('Can move here');
  await expect(caption).not.toContainText('You could lose it');
  await page.locator('#settings-open').click();
  await page.locator('#tips-row').click();
  await page.locator('#settings-done').click();
  await expect(caption).toContainText('You could lose it');
});

test('announces the turn with light, vibration and sound', async ({ page }) => {
  await page.addInitScript(() => {
    const log: unknown[] = [];
    const session = { type: 'auto' };
    Object.defineProperty(navigator, 'vibrate', { value: (pattern: unknown) => log.push(pattern) });
    Object.defineProperty(navigator, 'audioSession', { value: session });
    Object.assign(window, { log, session });
  });
  const table = new Table(page);
  await page.goto('./');
  await page.locator('#go-ai').click();
  await page.locator('#start-ai').click();
  await expect(page.locator('#says')).toHaveClass(/yours/);
  await expect(page.locator('#turn-flash')).toHaveText('Your turn');
  await expect(page).toHaveTitle('● Your turn');
  const vibrations = (): Promise<number> =>
    page.evaluate(() => (window as unknown as { log: unknown[] }).log.filter((p) => String(p) === '35,60,35').length);
  expect(await vibrations()).toBe(1);
  // The setting that lets a page be heard on an iPhone with the silent switch on.
  expect(await page.evaluate(() => (window as unknown as { session: { type: string } }).session.type)).toBe('playback');
  await table.play('e2', 'e4');
  await table.expectMoves(2);
  await expect.poll(vibrations).toBe(2);
});

test('the witchcraft style can be switched on in a game, and is remembered', async ({ page }) => {
  const table = await openGame(page, 'e2e4 d7d5');
  await page.locator('#settings-open').click();
  await pick(page, '#settings', 'Witchcraft');
  await page.locator('#settings-done').click();
  await expect(page.locator('html')).toHaveAttribute('data-style', 'magic');
  await table.tap('g1', 0.5);
  await expect(page.locator('#caption')).toContainText('Knight · dragon');
  await table.tap('g1', 0.5);
  await table.play('e4', 'd5');
  await table.ready();
  await expect.poll(() => table.models()).toBe(31);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-style', 'magic');
  await expect(page.locator('#menu input[name="style"][value="magic"]')).toBeChecked();
  expect(table.errors).toEqual([]);
});

test('the dragon breathes fire from time to time, and the witch flies a loop', async ({ page }) => {
  const table = new Table(page);
  await page.addInitScript(() => localStorage.setItem('gambit.style', 'magic'));
  await page.goto('./');
  // Tests ask for reduced motion, which keeps the flyers still, so time is moved by hand.
  const at = (from: number, to: number): Promise<{ wisps: number; lift: number }> =>
    page.evaluate(([start, end]) => {
      interface Ambience {
        step: (time: number) => void;
        wisps: { active: number };
        flyers: { rig?: { position: { y: number } } }[];
      }
      const { ambience } = (window as unknown as { gambit: { stage: { ambience: Ambience } } }).gambit.stage;
      for (let time = start; time <= end; time += 1 / 30) ambience.step(time);
      return { wisps: ambience.wisps.active, lift: ambience.flyers[1].rig?.position.y ?? 0 };
    }, [from, to] as const);
  expect((await at(0, 5)).wisps).toBeLessThan(40);
  expect((await at(5, 7.5)).wisps).toBeGreaterThan(70);
  expect((await at(7.5, 8.4)).lift).toBeGreaterThan(1);
  expect((await at(8.4, 13)).wisps).toBeLessThan(40);
  expect((await at(13, 23.5)).wisps).toBeGreaterThan(70);
  expect(table.errors).toEqual([]);
});

test('shows its version', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#version')).toHaveText(`Gambit v${pkg.version}`);
});

test('a setup taller than the phone scrolls, wherever the finger lands', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('./');
  await page.locator('#go-online').click();
  const start = page.locator('#start-online');
  await expect(start).not.toBeInViewport();
  // On the title, outside the panel. Chromium scrolls from the panel even when iPhones do not.
  const touch = await page.context().newCDPSession(page);
  const x = 100;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 130 }] });
  for (let y = 120; y >= 0; y -= 10) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.locator('#menu').evaluate((menu) => menu.scrollTop)).toBeGreaterThan(50);
  await start.scrollIntoViewIfNeeded();
  await expect(start).toBeInViewport({ ratio: 1 });
});

const seat = async (browser: Browser, url: string): Promise<Table> => {
  const table = new Table(await (await browser.newContext()).newPage());
  await table.page.goto(url);
  return table;
};

test('the host sets time, tips and style for both players @relay', async ({ browser }) => {
  test.setTimeout(150_000);
  const host = await seat(browser, './');
  await host.page.locator('.styles label', { hasText: 'Witchcraft' }).click();
  await host.page.locator('#go-online').click();
  await host.page.locator('#rules label', { hasText: /^5$/ }).click();
  await host.page.locator('#rules label', { hasText: /^5m$/ }).click();
  await host.page.locator('#rules .switch').click();
  await host.page.locator('#start-online').click();
  const guest = await seat(browser, await host.page.locator('#invite-link').innerText());
  await expect(host.page.locator('#invite')).toBeHidden({ timeout: 30_000 });
  await expect(guest.page.locator('#player-bottom time')).toHaveText('5:00');
  await expect(guest.page.locator('html')).toHaveAttribute('data-style', 'magic');
  await host.play('e2', 'e4');
  await guest.expectMoves(1);
  await expect(guest.page.locator('#player-bottom .turn')).toHaveText(/^4:[0-5]\d$/);
  await expect(guest.page.locator('#player-bottom time')).toHaveText(/^4:[0-5]\d$/);
  await expect(host.page.locator('#player-top time')).toHaveText(/^4:[0-5]\d$/);
  await guest.page.locator('#settings-open').click();
  await expect(guest.page.locator('#set-tips')).toBeDisabled();
  await expect(guest.page.locator('#set-tips')).not.toBeChecked();
  await host.page.locator('#settings-open').click();
  await host.page.locator('#tips-row').click();
  await expect(guest.page.locator('#set-tips')).toBeChecked({ timeout: 30_000 });
  // The guest may still prefer the classic look, which survives a reload and leaves the host alone.
  await pick(guest.page, '#settings', 'Classic');
  await guest.page.locator('#settings-done').click();
  await guest.page.reload();
  await expect(guest.page.locator('html')).toHaveAttribute('data-style', 'classic');
  await expect(host.page.locator('html')).toHaveAttribute('data-style', 'magic');
  expect([...host.errors, ...guest.errors]).toEqual([]);
});
