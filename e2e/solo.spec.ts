import { expect, test } from '@playwright/test';
import { Table } from './table';

test('explains a selected piece, then plays the computer with undo and hint', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.waitForTimeout(500);
  await table.tap('g1');
  const caption = page.locator('#caption');
  await expect(caption).toContainText('Knight');
  await expect(caption).toContainText('L shape');
  await expect(caption).toContainText('Can move here');
  await table.tap('a1');
  await expect(caption).toContainText('Blocked for now');

  await table.play('e2', 'e4');
  await table.expectMoves(2);
  await expect(caption).toContainText('Your turn');
  await expect(page.locator('#undo')).toBeEnabled();
  await expect(async () => {
    await page.locator('#undo').click();
    expect((await table.moves()).length).toBe(0);
  }).toPass();

  await expect(async () => {
    await page.locator('#hint').click();
    await expect(caption).toContainText('Try this', { timeout: 6000 });
  }).toPass();
  expect(table.errors).toEqual([]);
});

test('hard level answers in time', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.locator('label', { hasText: 'Hard' }).click();
  await page.locator('#menu-ai label', { hasText: 'Black' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await table.expectMoves(1);
  await expect(page.locator('#caption')).toContainText('Your turn');
  expect(table.errors).toEqual([]);
});

test('two players on one device reach checkmate and can play again', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await page.getByRole('button', { name: /Share this device/ }).click();
  await page.locator('#menu-local').getByRole('button', { name: 'Start game' }).click();
  for (const [from, to] of [['e2', 'e4'], ['e7', 'e5'], ['d1', 'h5'], ['b8', 'c6'], ['f1', 'c4'], ['g8', 'f6'], ['h5', 'f7']]) {
    await table.play(from, to);
  }
  const result = page.locator('#result');
  await expect(result).toContainText('Gold wins');
  await expect(result).toContainText('Checkmate');
  await page.getByRole('button', { name: 'Play again' }).click();
  await table.expectMoves(0);
  expect(table.errors).toEqual([]);
});

test('promotes, castles, and resumes after a reload', async ({ page }) => {
  const table = new Table(page);
  // White can castle short and has a pawn on b7 ready to take on a8.
  const moves = 'e2e4 a7a5 b2b4 a5b4 a2a3 b4a3 g1f3 h7h6 f1c4 h6h5 c2c4'.split(' ').slice(0, 10);
  const save = { mode: { kind: 'local' }, moves };
  await page.goto('./');
  await page.evaluate((s) => localStorage.setItem('gambit.save', JSON.stringify(s)), save);
  await page.reload();
  await page.getByRole('button', { name: /Continue your game/ }).click();
  await table.expectMoves(10);
  await table.play('e1', 'g1');
  expect((await table.moves()).at(-1)).toBe('e1g1');
  await table.play('a3', 'a2');
  await table.play('d2', 'd3');
  await table.tap('a2');
  await expect(async () => {
    if (await page.locator('#promotion').isVisible()) return;
    await table.tap('a2');
    await expect(page.locator('#caption')).toContainText('Pawn', { timeout: 700 });
    await table.tap('b1');
    await expect(page.locator('#promotion')).toBeVisible({ timeout: 1500 });
  }).toPass();
  await page.getByRole('button', { name: 'Knight' }).click();
  await expect.poll(async () => (await table.moves()).at(-1)).toBe('a2b1n');

  await page.reload();
  await page.getByRole('button', { name: /Continue your game/ }).click();
  await table.expectMoves(14);
  expect(table.errors).toEqual([]);
});

test('switches to Portuguese, remembers it, and explains in it', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await expect(page.getByRole('button', { name: /Play the computer/ })).toBeVisible();
  await page.locator('.languages label', { hasText: 'PT' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await page.reload();
  await page.getByRole('button', { name: /Jogar neste aparelho/ }).click();
  await page.locator('#start-local').click();
  await expect(page.locator('#caption')).toContainText('Vez das douradas');
  await table.tap('b1');
  await expect(page.locator('#caption')).toContainText('Cavalo');
  await expect(page.locator('#caption')).toContainText('Pode ir');
  await table.play('e2', 'e4');
  await expect(page.locator('#caption')).toContainText('As douradas moveram o peão para e4.');
  await expect(page.locator('#resign')).toContainText('Desistir');
  expect(table.errors).toEqual([]);
});

test.describe('with full motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('animates a capture without errors', async ({ page }) => {
    const table = new Table(page);
    await page.goto('./');
    const save = { mode: { kind: 'local' }, moves: ['e2e4', 'd7d5'] };
    await page.evaluate((s) => localStorage.setItem('gambit.save', JSON.stringify(s)), save);
    await page.reload();
    await page.getByRole('button', { name: /Continue your game/ }).click();
    await table.play('e4', 'd5');
    await table.ready();
    await expect(page.locator('#caption')).toContainText('Gold took a pawn on d5 with the pawn.');
    expect(table.errors).toEqual([]);
  });
});
