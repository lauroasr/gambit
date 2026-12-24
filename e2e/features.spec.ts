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

test('shows its version', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#version')).toHaveText(`Gambit v${pkg.version}`);
});

const seat = async (browser: Browser, url: string): Promise<Table> => {
  const table = new Table(await (await browser.newContext()).newPage());
  await table.page.goto(url);
  return table;
};

test('the host sets time and tips for both players @relay', async ({ browser }) => {
  test.setTimeout(150_000);
  const host = await seat(browser, './');
  await host.page.locator('#go-online').click();
  await host.page.locator('#rules label', { hasText: /^5$/ }).click();
  await host.page.locator('#rules .switch').click();
  await host.page.locator('#start-online').click();
  const guest = await seat(browser, await host.page.locator('#invite-link').innerText());
  await expect(host.page.locator('#invite')).toBeHidden({ timeout: 30_000 });
  await expect(guest.page.locator('#player-bottom time')).toHaveText('5:00');
  await host.play('e2', 'e4');
  await guest.expectMoves(1);
  await expect(guest.page.locator('#player-bottom time')).toHaveText(/^4:5\d$/);
  await expect(host.page.locator('#player-top time')).toHaveText(/^4:5\d$/);
  await guest.page.locator('#settings-open').click();
  await expect(guest.page.locator('#set-tips')).toBeDisabled();
  await expect(guest.page.locator('#set-tips')).not.toBeChecked();
  await host.page.locator('#settings-open').click();
  await host.page.locator('#tips-row').click();
  await expect(guest.page.locator('#set-tips')).toBeChecked({ timeout: 30_000 });
  expect([...host.errors, ...guest.errors]).toEqual([]);
});
