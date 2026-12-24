import { type Page, expect } from '@playwright/test';

/** The parts of the running app the tests read. */
interface GambitWindow {
  gambit: {
    busy: boolean;
    match: { current: { moves: string[]; turn: string } };
    stage: {
      squareOnScreen: (square: string, height: number) => { x: number; y: number };
      pieces: Map<string, { position: { y: number } }>;
      scene: { children: { kind?: string }[] };
    };
  };
}

/** Drives one player's screen the way a finger would. */
export class Table {
  readonly page: Page;
  readonly errors: string[] = [];

  constructor(page: Page) {
    this.page = page;
    page.on('pageerror', (error) => this.errors.push(error.message));
  }

  /** Taps a square, or the body of the piece on it when given a height. */
  async tap(square: string, height = 0): Promise<void> {
    const point = await this.page.evaluate(
      ([s, h]) => (window as unknown as GambitWindow).gambit.stage.squareOnScreen(s, h),
      [square, height] as const,
    );
    await this.page.mouse.click(point.x, point.y);
  }

  /** Starts a game for two on this device, from the menu. */
  async startLocal(): Promise<void> {
    await this.page.locator('#go-local').click();
    await this.page.locator('#start-local').click();
  }

  moves(): Promise<string[]> {
    return this.page.evaluate(() => (window as unknown as GambitWindow).gambit.match.current.moves);
  }

  async expectMoves(count: number): Promise<void> {
    await expect.poll(async () => (await this.moves()).length, { timeout: 30_000 }).toBe(count);
  }

  /** Squares whose piece hangs in the air. */
  floating(): Promise<string[]> {
    return this.page.evaluate(() => {
      const { pieces } = (window as unknown as GambitWindow).gambit.stage;
      return [...pieces].filter(([, piece]) => piece.position.y > 0.01).map(([square]) => square);
    });
  }

  /** Piece models in the scene, including any the board has lost track of. */
  models(): Promise<number> {
    return this.page.evaluate(
      () => (window as unknown as GambitWindow).gambit.stage.scene.children.filter((child) => child.kind).length,
    );
  }

  /** Waits until no move is being animated. */
  async ready(): Promise<void> {
    await this.page.waitForFunction(() => !(window as unknown as GambitWindow).gambit.busy);
  }

  /** Selects and moves, retrying while an animation still holds the board. */
  async play(from: string, to: string): Promise<void> {
    const before = (await this.moves()).length;
    await expect(async () => {
      if ((await this.moves()).length > before) return;
      await this.ready();
      const key = this.page.locator('#caption .key');
      if (!(await key.isVisible())) await this.tap(from, 0.55);
      await expect(key).toBeVisible({ timeout: 4000 });
      await this.tap(to);
      expect((await this.moves()).length).toBeGreaterThan(before);
    }).toPass({ timeout: 30_000 });
  }
}
