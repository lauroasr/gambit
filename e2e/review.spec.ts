import { type Page, expect, test } from '@playwright/test';
import { Table } from './table';

/** Starts from stored games, in the format the menu reads. */
const withSaves = async (page: Page, saves: unknown): Promise<void> => {
  await page.goto('./');
  await page.evaluate((s) => localStorage.setItem('gambit.save', JSON.stringify(s)), saves);
  await page.reload();
};
const local = (moves: string): object => ({ mode: { kind: 'local' }, moves: moves.split(' ') });

test('keeps each unfinished game when another kind starts', async ({ page }) => {
  await withSaves(page, { mode: { kind: 'ai', level: 'hard', human: 'w' }, moves: ['e2e4', 'e7e5'] });
  await expect(page.locator('#resumes button')).toHaveCount(1);
  await new Table(page).startLocal();
  await page.locator('#to-menu').click();
  await expect(page.locator('#resumes button')).toHaveCount(2);
  await page.locator('#go-online').click();
  await page.locator('#start-online').click();
  await page.locator('#cancel-invite').click();
  await expect(page.locator('#resumes button')).toHaveCount(2);
  await expect(page.locator('#resumes')).toContainText('Computer, hard, move 1');
});

test('a damaged save does not take the others with it', async ({ page }) => {
  await withSaves(page, {
    ai: { mode: { kind: 'ai', level: 'easy', human: 'w' }, moves: ['e2e5'] },
    local: local('e2e4'),
  });
  await expect(page.locator('#resumes button')).toHaveCount(1);
  await expect(page.locator('#resumes')).toContainText('On this device');
});

test('puts a piece down when another is picked up', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await table.startLocal();
  for (const square of ['g1', 'e2', 'd2']) {
    await table.tap(square, 0.4);
    await expect.poll(() => table.floating()).toEqual([square]);
  }
  await expect(page.locator('#caption')).toContainText('Pawn');
});

test('leaves no stray piece when a promotion is interrupted', async ({ page }) => {
  const table = new Table(page);
  await withSaves(page, local('a2a4 b7b5 a4b5 a7a6 b5a6 h7h6 a6a7 h6h5'));
  await page.getByRole('button', { name: /Continue your game/ }).click();
  await table.ready();
  await table.tap('a7', 0.4);
  await expect(page.locator('#caption')).toContainText('Can capture');
  await table.tap('b8', 0.4);
  await page.locator('#promote-choices button').first().click();
  // Leaves on the very frame the pawn starts to shrink.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const { stage } = (window as unknown as { gambit: { stage: { pieces: Map<string, { scale: { x: number } }> } } })
          .gambit;
        const watch = (): void => {
          if ((stage.pieces.get('b8')?.scale.x ?? 1) === 1) return void requestAnimationFrame(watch);
          document.getElementById('to-menu')?.click();
          resolve();
        };
        watch();
      }),
  );
  await table.startLocal();
  await table.ready();
  await page.waitForTimeout(800);
  expect(await table.models()).toBe(32);
  expect(table.errors).toEqual([]);
});

test('offers a rematch after looking at the final board', async ({ page }) => {
  const table = new Table(page);
  await withSaves(page, { local: local('f2f3 e7e5 g2g4') });
  await page.locator('#resumes button').click();
  await table.play('d8', 'h4');
  await page.getByRole('button', { name: 'See board' }).click();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await table.expectMoves(0);
  await expect(page.locator('#resign')).toContainText('Resign');
});

test('says so when the computer cannot load', async ({ page }) => {
  await page.route('**/worker-*.js', (route) => route.fulfill({ status: 404 }));
  const table = new Table(page);
  await page.goto('./');
  await page.locator('#go-ai').click();
  await page.locator('#start-ai').click();
  await table.play('e2', 'e4');
  await expect(page.locator('#caption')).toContainText('The computer did not load');
});

test('says so when the relays cannot be reached', async ({ page }) => {
  await page.routeWebSocket(/mqtt/, (socket) => socket.close());
  await page.goto('./');
  await page.locator('#go-online').click();
  await page.locator('#start-online').click();
  await expect(page.locator('#invite-status')).toContainText('Waiting for your friend');
  await expect(page.locator('#invite-status')).toContainText('Cannot connect', { timeout: 25_000 });
});

test('opens with site storage blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  const table = new Table(page);
  await page.goto('./');
  await table.startLocal();
  await table.play('e2', 'e4');
  expect(table.errors).toEqual([]);
});

test('changes language during a game', async ({ page }) => {
  const table = new Table(page);
  await page.goto('./');
  await table.startLocal();
  await table.tap('b1', 0.4);
  await expect(page.locator('#caption')).toContainText('Knight');
  await page.locator('#settings-open').click();
  await page.locator('#settings label', { hasText: 'Português' }).click();
  await page.locator('#settings-done').click();
  await expect(page.locator('#caption')).toContainText('Cavalo');
  await expect(page.locator('#resign')).toContainText('Desistir');
});

test('centres the board in a large, squarish window', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1100 });
  const table = new Table(page);
  await page.goto('./');
  await table.startLocal();
  await page.waitForTimeout(500);
  const [a, h] = await page.evaluate(() => {
    const { stage } = (window as unknown as { gambit: { stage: { squareOnScreen: (s: string) => { x: number } } } }).gambit;
    return [stage.squareOnScreen('a1').x, stage.squareOnScreen('h1').x];
  });
  expect(Math.abs((a + h) / 2 - 600)).toBeLessThan(20);
  expect(table.errors).toEqual([]);
});
