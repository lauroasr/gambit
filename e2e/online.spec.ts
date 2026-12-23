import { type Browser, expect, test } from '@playwright/test';
import { Table } from './table';

const seat = async (browser: Browser, url: string): Promise<Table> => {
  const context = await browser.newContext();
  const table = new Table(await context.newPage());
  await table.page.goto(url);
  return table;
};

// Uses the real public relays, end to end.
test('two phones play through an invite link @relay', async ({ browser }) => {
  test.setTimeout(150_000);
  const host = await seat(browser, './');
  await host.page.getByRole('button', { name: /Invite a friend/ }).click();
  await host.page.getByRole('button', { name: 'Create invite' }).click();
  const link = await host.page.locator('#invite-link').innerText();
  expect(link).toMatch(/#join=[\w-]{22}$/);

  const guest = await seat(browser, link);
  await expect(host.page.locator('#invite')).toBeHidden({ timeout: 30_000 });
  await expect(guest.page.locator('#caption')).toContainText('Friend to move');
  await expect(guest.page.locator('#player-top')).toContainText('online');

  await host.play('e2', 'e4');
  await guest.expectMoves(1);
  await guest.play('e7', 'e5');
  await host.expectMoves(2);

  // A reload keeps the seat and the game.
  await guest.page.reload();
  await guest.expectMoves(2);
  await host.play('g1', 'f3');
  await guest.expectMoves(3);
  await expect(guest.page.locator('#caption')).toContainText('Your turn');

  // A third visitor watches and cannot move.
  const watcher = await seat(browser, link);
  await watcher.expectMoves(3);
  await watcher.tap('b8');
  await expect(watcher.page.locator('#caption')).toContainText('Black to move');
  await watcher.page.context().close();

  await guest.page.locator('#resign').click();
  await guest.page.getByRole('button', { name: 'Resign' }).last().click();
  await expect(host.page.locator('#result')).toContainText('You win', { timeout: 30_000 });
  await expect(guest.page.locator('#result')).toContainText('You lose');

  await host.page.getByRole('button', { name: 'Play again' }).click();
  await guest.page.getByRole('button', { name: 'Accept rematch' }).click({ timeout: 30_000 });
  await host.expectMoves(0);
  await guest.play('d2', 'd4');
  await host.expectMoves(1);
  expect([...host.errors, ...guest.errors]).toEqual([]);
});
