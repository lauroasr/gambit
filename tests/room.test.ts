import type { Color } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rules } from '../src/game/clock';
import { type RoomState, type Snapshot, addMove, createState, deliver, merge, overrun, startRematch, stop, toSnapshot, turnMs } from '../src/net/protocol';
import { Room } from '../src/net/room';

/** What the test sees of a room's connection. */
interface Wire {
  connected: boolean;
  published: Snapshot[];
  onMessage: (message: { topic: string; payload: Uint8Array; retained: boolean }) => void;
  onStatus: (connected: boolean) => void;
}
const { wires } = vi.hoisted(() => ({ wires: [] as unknown[] }));

vi.mock('../src/net/relay', () => ({
  Relay: class {
    connected = false;
    published: unknown[] = [];
    constructor() {
      wires.push(this);
    }
    connect(): Promise<void> {
      return Promise.resolve();
    }
    publish(_topic: string, payload: Uint8Array): void {
      if (this.connected) this.published.push(JSON.parse(new TextDecoder().decode(payload)));
    }
    restart(): void {
      // Sockets in these tests are dropped by hand.
    }
    close(): void {
      this.connected = false;
    }
  },
}));
// Real encryption works on another thread, which a simulated clock does not wait for.
vi.mock('../src/net/secret', () => ({
  createSecret: () => crypto.randomUUID(),
  deriveKeys: () => Promise.resolve({ topic: 't', key: null }),
  seal: (_key: unknown, _topic: string, value: unknown) => Promise.resolve(new TextEncoder().encode(JSON.stringify(value))),
  open: (_key: unknown, _topic: string, payload: Uint8Array) => Promise.resolve(JSON.parse(new TextDecoder().decode(payload))),
}));

const page = { hidden: false, listeners: new Set<() => void>() };
const storageListeners = new Set<(event: { key: string; newValue: string }) => void>();
const FREE: Rules = { limit: 0, turnLimit: 0, tips: true };
const FIVE_MINUTES: Rules = { ...FREE, limit: 300_000 };
const other = (color: Color): Color => (color === 'w' ? 'b' : 'w');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('addEventListener', (type: string, listener: () => void) => type === 'storage' && storageListeners.add(listener));
  vi.stubGlobal('removeEventListener', () => undefined);
  vi.stubGlobal('document', {
    get hidden() {
      return page.hidden;
    },
    addEventListener: (_type: string, listener: () => void) => page.listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => page.listeners.delete(listener),
  });
});
afterEach(() => {
  page.listeners.clear();
  storageListeners.clear();
  page.hidden = false;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** One real room, and a friend whose messages the test writes. */
class Game {
  room: Room;
  friend: RoomState;
  /** Whether the friend publishes every few seconds, as the app does. */
  beats = true;
  /** What a dishonest friend writes over every message. */
  lie: Partial<Snapshot> = {};
  /** How long messages of the friend take. */
  delay = 0;

  private constructor(room: Room, friend: RoomState) {
    this.room = room;
    this.friend = friend;
  }

  /** Seats both players. The friend plays White unless told otherwise. */
  static async start(mine: 'host' | 'guest', rules: Rules, friendColor: Color = 'w'): Promise<Game> {
    const host = mine === 'host';
    const room = host ? Room.create(other(friendColor), rules, 'classic') : Room.join(crypto.randomUUID());
    const friend = host ? createState('F', 'guest', 'w') : createState('F', 'host', friendColor, rules);
    const game = new Game(room, friend);
    await game.connect();
    await game.say();
    game.hear();
    await game.say();
    await game.pass(20_000);
    expect(room.color).toBe(other(friendColor));
    return game;
  }

  get wire(): Wire {
    return wires.at(-1) as Wire;
  }

  async connect(): Promise<void> {
    void this.room.start();
    await vi.advanceTimersByTimeAsync(0);
    this.link(true);
    await vi.advanceTimersByTimeAsync(0);
  }

  link(connected: boolean): void {
    this.wire.connected = connected;
    this.wire.onStatus(connected);
  }

  /** Delivers a message, by default the friend's present view of the game. */
  async say(snap: Partial<Snapshot> = {}, retained = false): Promise<void> {
    const payload = new TextEncoder().encode(JSON.stringify({ ...toSnapshot(this.friend), ...this.lie, ...snap }));
    if (this.delay) await vi.advanceTimersByTimeAsync(this.delay);
    this.wire.onMessage({ topic: 't', payload, retained });
    await vi.advanceTimersByTimeAsync(0);
  }

  hear(): void {
    this.friend = merge(this.friend, toSnapshot(this.room.state));
  }

  async pass(ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await vi.advanceTimersByTimeAsync(Math.min(4000, end - Date.now()));
      if (this.beats && this.wire.connected) await this.say();
    }
  }

  /** The device sleeps: time goes by, and nothing runs. */
  sleep(ms: number): void {
    vi.setSystemTime(Date.now() + ms);
  }

  async theirs(uci: string, booked?: number): Promise<void> {
    this.friend = addMove(this.friend, uci);
    if (booked !== undefined) this.friend = { ...this.friend, times: [...this.friend.times.slice(0, -1), booked] };
    await this.say();
  }

  mine(uci: string): void {
    this.room.move(uci);
    this.hear();
  }

  /** Loads the page again, as a browser does: it is hidden first, and then gone. */
  async reload(away = 0): Promise<void> {
    const { secret } = this.room;
    page.hidden = true;
    for (const listener of page.listeners) listener();
    this.room.close();
    page.hidden = false;
    this.sleep(away);
    this.room = Room.join(secret);
    await this.connect();
  }

  get turnMs(): number {
    return turnMs(this.room.state);
  }

  /** Two quick moves, after which it is the friend's turn again. */
  async open(): Promise<void> {
    await this.theirs('a2a3');
    await this.pass(5000);
    this.mine('a7a6');
  }
}

const LINE = 'a2a3 a7a6 b2b3 b7b6 c2c3 c7c6 d2d3 d7d6 e2e3 e7e6 f2f3 f7f6 g2g3 g7g6 h2h3 h7h6'.split(' ');

describe.each(['host', 'guest'] as const)('a dishonest friend against the %s', (role) => {
  it('cannot bill the time they thought in silence', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    game.beats = false;
    await game.pass(280_000);
    game.lie = { turnMs: 280_000 };
    await game.theirs('b2b3', 0);
    expect(game.room.state.moves).toHaveLength(3);
    expect(game.turnMs).toBeLessThan(1000);
    // Nor by insisting.
    game.beats = true;
    await game.pass(8000);
    expect(game.turnMs).toBeLessThan(9000);
  });

  it('cannot leave only a few seconds of the turn', async () => {
    const game = await Game.start(role, { ...FREE, turnLimit: 60_000 });
    await game.open();
    await game.pass(50_000);
    await game.say({ turnMs: 50_000 });
    game.lie = { turnMs: 50_000 };
    await game.theirs('b2b3', 0);
    expect(overrun(game.room.state)).toBeLessThan(-59_000);
  });

  it('cannot add up false times over a game', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    game.lie = { turnMs: 9_000_000 };
    for (let i = 0; i < LINE.length; i += 2) {
      await game.pass(1000);
      await game.theirs(LINE[i], 0);
      await game.pass(10_000);
      expect(overrun(game.room.state)).toBeLessThan(0);
      game.mine(LINE[i + 1]);
      await game.say();
    }
    const booked = game.room.state.times.filter((_, i) => i % 2 === 1);
    expect(booked).toHaveLength(8);
    // The very first turn may be longer: a guest cannot know when a game began.
    expect(Math.max(...booked.slice(1))).toBeLessThan(11_000);
    expect(booked[0]).toBeLessThan(35_000);
  });

  it('cannot bill what they thought before a reload', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    game.beats = false;
    await game.pass(200_000);
    await game.reload(3000);
    game.lie = { turnMs: 203_000 };
    await game.theirs('b2b3', 0);
    expect(game.room.state.moves).toHaveLength(3);
    expect(game.turnMs).toBeLessThan(5000);
  });

  it('can bill little more than a minute to a tab whose timers are held back', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    game.beats = false;
    for (let minute = 0; minute < 4; minute++) {
      game.sleep(56_000);
      await game.pass(4000);
    }
    game.lie = { turnMs: 240_000 };
    await game.theirs('b2b3', 0);
    expect(game.turnMs).toBeLessThan(65_000);
  });

  it('cannot play on for you when your page reloads', async () => {
    const game = await Game.start(role, FREE, 'b');
    game.mine('f2f3');
    await game.theirs('e7e5');
    await game.pass(4000);
    game.lie = { moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'], times: [0, 0, 0, 0] };
    await game.pass(8000);
    expect(game.room.state.moves).toEqual(['f2f3', 'e7e5']);
    await game.reload(1000);
    await game.say({}, true);
    await game.pass(8000);
    expect(game.room.state.moves).toEqual(['f2f3', 'e7e5']);
  });
});

describe.each(['host', 'guest'] as const)('an honest friend and the %s', (role) => {
  it('agree about the clocks on a slow network, without needless messages', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    game.delay = 3000;
    for (let i = 0; i < 8; i += 2) {
      await game.theirs(LINE[i]);
      await game.pass(10_000);
      expect(Math.abs(game.turnMs - turnMs(game.friend))).toBeLessThan(4000);
      game.mine(LINE[i + 1]);
      await game.pass(8000);
    }
    expect(game.room.state.moves).toEqual(LINE.slice(0, 8));
    expect(game.friend.moves).toEqual(LINE.slice(0, 8));
    const before = game.wire.published.length;
    game.delay = 0;
    await game.pass(40_000);
    expect(game.wire.published.length - before).toBeLessThanOrEqual(11);
  });

  it('count the time you slept through, even if old messages arrive first', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    await game.pass(8000);
    const waiting = toSnapshot(game.friend);
    game.friend = addMove(game.friend, 'b2b3');
    game.sleep(100_000);
    await game.say(waiting);
    await game.say({ ...toSnapshot(game.friend), turnMs: 0 });
    await game.pass(8000);
    expect(game.turnMs).toBeGreaterThan(105_000);
    expect(game.turnMs).toBeLessThan(110_000);
  });

  it('count the time you were offline', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    await game.pass(20_000);
    game.link(false);
    game.friend = addMove(game.friend, 'b2b3');
    await game.pass(100_000);
    game.link(true);
    await game.say({}, true);
    expect(game.turnMs).toBeGreaterThan(99_000);
    expect(game.turnMs).toBeLessThan(101_000);
  });

  it('count the time your page was closed, but not the time before it', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    await game.pass(60_000);
    const moved = addMove(game.friend, 'b2b3');
    game.friend = moved;
    await game.reload(50_000);
    await game.say({}, true);
    expect(game.room.state.moves).toHaveLength(3);
    expect(game.turnMs).toBeGreaterThan(49_000);
    expect(game.turnMs).toBeLessThan(52_000);
  });

  it('give a move that waited for the network its full turn', async () => {
    const game = await Game.start(role, { ...FREE, turnLimit: 60_000 });
    await game.open();
    game.beats = false;
    game.friend = addMove(game.friend, 'b2b3', Date.now(), true);
    await game.pass(100_000);
    game.friend = deliver(game.friend);
    await game.say();
    expect(overrun(game.room.state)).toBe(-60_000);
  });

  it('play on after a reload, with a move made meanwhile', async () => {
    const game = await Game.start(role, FIVE_MINUTES);
    await game.open();
    game.friend = addMove(game.friend, 'b2b3');
    await game.reload(2000);
    await game.say({}, true);
    game.mine('b7b6');
    await game.reload(2000);
    await game.say({}, true);
    await game.theirs('c2c3');
    expect(game.room.state.moves).toEqual(LINE.slice(0, 5));
    expect(game.friend.moves).toEqual(LINE.slice(0, 5));
    expect(game.room.state).toMatchObject({ limit: 300_000, expired: null });
  });

  it('play with a version that knows no clocks', async () => {
    const game = await Game.start(role, FREE);
    // JSON drops what is undefined, as if the field had never existed.
    const none = { times: undefined, turnMs: undefined, expired: undefined, limit: undefined, turnLimit: undefined, tips: undefined, style: undefined };
    game.lie = none;
    await game.open();
    await game.theirs('b2b3');
    await game.pass(30_000);
    await game.reload(2000);
    await game.say({}, true);
    game.mine('b7b6');
    await game.pass(8000);
    await game.theirs('c2c3');
    expect(game.room.state).toMatchObject({ moves: LINE.slice(0, 5), limit: 0, turnLimit: 0, expired: null });
  });
});

describe('a new game', () => {
  it('begins for a guest who asked, reloaded, and was away when it did', async () => {
    const game = await Game.start('guest', { ...FREE, limit: 100_000 }, 'b');
    game.mine('e2e4');
    game.room.resign();
    game.room.requestRematch();
    game.hear();
    const asked = game.friend.peerRematch;
    expect(asked).toBe(true);
    game.friend = startRematch({ ...game.friend, rematch: true });
    game.friend = addMove(game.friend, 'd2d4');
    // Several messages about the new game are missed, and only the last is left at the broker.
    await game.reload(30_000);
    await game.say({}, true);
    expect(game.room.state).toMatchObject({ game: 1, moves: ['d2d4'], resigned: null, rematch: false, limit: 100_000 });
    expect(game.room.color).toBe('b');
    expect(game.turnMs).toBeGreaterThan(29_000);
    expect(game.turnMs).toBeLessThan(31_000);
    game.mine('d7d5');
    expect(game.friend.moves).toEqual(['d2d4', 'd7d5']);
  });

  it('begins in a second tab of the guest, although the first one asked', async () => {
    const game = await Game.start('guest', FIVE_MINUTES, 'b');
    game.mine('e2e4');
    game.room.resign();
    game.friend = startRematch({ ...game.friend, rematch: true, peerRematch: true });
    await game.say();
    expect(game.room.state.game).toBe(0);
    const newValue = JSON.stringify({ ...game.room.state, rematch: true });
    for (const listener of storageListeners) listener({ key: `gambit.room.${game.room.secret}`, newValue });
    await game.say();
    expect(game.room.state).toMatchObject({ game: 1, moves: [], resigned: null });
  });

  it('begins for a host whose guest asks', async () => {
    const game = await Game.start('host', FIVE_MINUTES);
    await game.open();
    game.friend = { ...stop(game.friend, 'resigned', 'w'), rematch: true };
    await game.say();
    game.room.requestRematch();
    game.hear();
    expect(game.friend).toMatchObject({ game: 1, moves: [], resigned: null, hostColor: 'w' });
    await game.pass(8000);
    expect(game.room.state).toMatchObject({ game: 1, moves: [] });
  });

  it('cannot charge the guest for time before the last game ended', async () => {
    const game = await Game.start('guest', FIVE_MINUTES, 'b');
    game.mine('e2e4');
    game.room.resign();
    game.room.requestRematch();
    game.hear();
    game.friend = addMove(startRematch({ ...game.friend, rematch: true }), 'd2d4');
    await game.say({ turnMs: 9_000_000 });
    expect(game.room.state).toMatchObject({ game: 1, moves: ['d2d4'] });
    expect(game.turnMs).toBeLessThan(1000);
  });

  it('does not charge a guest for the time before they opened the link', async () => {
    const room = Room.join(crypto.randomUUID());
    void room.start();
    await vi.advanceTimersByTimeAsync(0);
    const host = addMove(createState('F', 'host', 'w', FIVE_MINUTES), 'e2e4');
    const wire = wires.at(-1) as Wire;
    const payload = new TextEncoder().encode(JSON.stringify({ ...toSnapshot(host), turnMs: 299_000 }));
    wire.onMessage({ topic: 't', payload, retained: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(room.state).toMatchObject({ moves: ['e2e4'], expired: null });
    expect(turnMs(room.state)).toBeLessThan(1000);
    room.close();
  });
});
