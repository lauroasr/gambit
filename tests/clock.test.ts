import { describe, expect, it } from 'vitest';
import { fitTimes, formatClock, formatLeft, overtime, spent } from '../src/game/clock';
import { Match } from '../src/game/match';
import {
  type RoomState,
  addMove,
  createState,
  deliver,
  merge,
  overrun,
  parseSnapshot,
  reseat,
  restoreState,
  roomStyle,
  startRematch,
  stop,
  toSnapshot,
  turnMs,
} from '../src/net/protocol';
import { Room } from '../src/net/room';
import { storage } from '../src/storage';

const LIMIT = 60_000;
/** Two seated players with a minute each. The host plays White and has moved at 1000. */
const opening = (limit = LIMIT, turnLimit = 0): [RoomState, RoomState] => {
  let host = createState('H', 'host', 'w', { limit, turnLimit, tips: true }, 0);
  let guest = createState('G', 'guest', 'w', undefined, 0);
  host = merge(host, toSnapshot(guest, 0), false, 0);
  guest = merge(guest, toSnapshot(host, 0), false, 0);
  host = addMove(host, 'e2e4', 1000);
  guest = merge(guest, toSnapshot(host, 1000), false, 1000);
  return [host, guest];
};

describe('clock', () => {
  it('formats elapsed and remaining time', () => {
    expect([0, 61_999, 3_600_000].map(formatClock)).toEqual(['0:00', '1:01', '1:00:00']);
    expect([1, 59_001, 0, -5].map(formatLeft)).toEqual(['0:01', '1:00', '0:00', '0:00']);
  });

  it('adds up each side, and pads times that old saves lack', () => {
    expect([spent([1, 10, 2, 20], 'w'), spent([1, 10, 2, 20], 'b')]).toEqual([3, 30]);
    expect(fitTimes(undefined, 2)).toEqual([0, 0]);
    expect(fitTimes([5, 6, 7], 2)).toEqual([5, 6]);
  });

  it('ends a match on time, until the last move is taken back', () => {
    const match = Match.from(['e2e4']);
    match.expire('b');
    expect(match.outcome()).toEqual({ kind: 'won', winner: 'w', reason: 'time' });
    match.undo();
    expect(match.outcome().kind).toBe('playing');
  });
});

describe('king safety', () => {
  it('names the squares the king may not enter, and who guards them', () => {
    const match = Match.from('e2e4 a7a6 e1e2 a6a5 e2e3 a5a4 e3d4 b7b6'.split(' '));
    expect(match.guarded('d4')).toEqual([{ square: 'c5', by: { type: 'p', square: 'b6' } }]);
    expect(match.guarded('e4')).toEqual([]);
    expect(match.targets('d4')).toHaveLength(6);
  });

  it('sees through the square the king leaves', () => {
    // The queen on e4 checks along the e-file, so stepping away from it to e1 does not help.
    const match = Match.from('e2e4 e7e5 e1e2 d8h4 a2a3 h4e4'.split(' '));
    const blocked = match.guarded('e2').map((g) => g.square);
    const legal = match.targets('e2').map((target) => target.to);
    expect(blocked.some((square) => legal.includes(square))).toBe(false);
    expect(blocked).toEqual(expect.arrayContaining(['e1', 'e3']));
  });
});

describe('online clocks', () => {
  it('starts with the first move and books the time of each', () => {
    let [host, guest] = opening();
    expect(turnMs(guest, 5000)).toBe(4000);
    guest = addMove(guest, 'e7e5', 11_000);
    expect(guest.times).toEqual([0, 10_000]);
    host = merge(host, toSnapshot(guest, 11_000), false, 12_000);
    expect(host.times).toEqual([0, 10_000]);
    // The message was a second late, but no longer than one can tell.
    expect(turnMs(host, 13_000)).toBeLessThanOrEqual(2000);
  });

  it('gives the guest the rules of the host', () => {
    expect(opening()[1]).toMatchObject({ limit: LIMIT, tips: true });
  });

  it('catches up after a phone slept, but never past its own last move', () => {
    const [host, guest] = opening();
    const asleep = { ...guest, turnAt: 40_000 };
    expect(turnMs(merge(asleep, toSnapshot(host, 41_000), false, 41_000), 41_000)).toBe(40_000);
    const forged = { ...toSnapshot(host, 5000), turnMs: 9_000_000 };
    expect(overrun(merge(guest, forged, false, 5000), 5000)).toBeLessThan(0);
  });

  it('does not charge the friend for a move that could not be sent', () => {
    let [host, guest] = opening();
    guest = addMove(guest, 'e7e5', 2000);
    host = merge(host, toSnapshot(guest, 2000), false, 2000);
    // The host moves in a tunnel, and comes out two minutes later.
    host = addMove(host, 'g1f3', 3000, true);
    host = deliver(host, 123_000);
    guest = merge(guest, toSnapshot(host, 123_500), false, 123_500);
    expect(guest.moves).toHaveLength(3);
    expect(turnMs(guest, 123_500)).toBeLessThan(1000);
    expect(deliver(host, 200_000)).toBe(host);
  });

  it('keeps the clock of a watcher whose host sends none', () => {
    const host = addMove(createState('H', 'host', 'w', undefined, 0), 'e2e4', 0);
    const old = { ...toSnapshot({ ...host, guest: 'G' }, 0), times: null, turnMs: 0 };
    const watching = merge(createState('T', 'guest', 'w', undefined, 0), old, false, 1000);
    expect(merge(watching, old, false, 9000)).toBe(watching);
  });

  it('stays quiet while both clocks agree', () => {
    const [host, guest] = opening();
    expect(merge(guest, toSnapshot(host, 9000), false, 9300)).toBe(guest);
  });

  it('accepts a loss on time from the loser, or from us only if our clock agrees', () => {
    const [host, guest] = opening();
    const lost = stop(guest, 'expired', 'b', 61_000);
    expect(merge(host, toSnapshot(lost, 61_000), false, 61_100).expired).toBe('b');
    const claim = stop(host, 'expired', 'b', 20_000);
    expect(merge(guest, toSnapshot(claim, 20_000), false, 20_000).expired).toBeNull();
    const fair = stop(host, 'expired', 'b', 72_000);
    expect(merge(guest, toSnapshot(fair, 72_000), false, 72_000).expired).toBe('b');
  });

  it('takes back a claim when a move made in time arrives late', () => {
    const [host, guest] = opening();
    const claim = { ...stop(host, 'expired', 'b', 75_000), rematch: true };
    const moved = addMove(guest, 'e7e5', 30_000);
    const next = merge(claim, toSnapshot(moved, 76_000), false, 76_000);
    expect(next).toMatchObject({ expired: null, stoppedAt: null, rematch: false, moves: ['e2e4', 'e7e5'] });
    const late = addMove(guest, 'e7e5', 70_000);
    expect(merge(claim, toSnapshot(late, 76_000), false, 76_000).expired).toBe('b');
  });

  it('lifts the limit for a friend whose version has no clocks', () => {
    const host = createState('H', 'host', 'w', { limit: LIMIT, turnLimit: 0, tips: false }, 0);
    const { v, from, hostColor, guest, game, moves, resigned, rematch, closed } = toSnapshot(createState('G', 'guest', 'w'));
    const old = parseSnapshot({ v, from, hostColor, guest, game, moves, resigned, rematch, closed });
    expect(old).toMatchObject({ times: null, limit: 0, tips: true, expired: null });
    expect(old && merge(host, old).limit).toBe(0);
  });

  it('measures the moves of a friend who sends no times', () => {
    const [host, guest] = opening(0);
    const old = { ...toSnapshot(addMove(guest, 'e7e5', 6000), 6000), times: null, turnMs: 0 };
    expect(merge(host, old, false, 7000).times).toEqual([0, 6000]);
  });

  it('rejects malformed clocks', () => {
    const good = toSnapshot(opening()[0], 2000);
    expect(parseSnapshot(JSON.parse(JSON.stringify(good)))).toEqual(good);
    for (const bad of [{ times: [] }, { times: [-1] }, { times: ['1'] }, { turnMs: NaN }, { limit: 1e12 }, { turnLimit: -1 }, { turnLimit: 1.5 }, { expired: 'x' }]) {
      expect(parseSnapshot({ ...good, ...bad })).toBeNull();
    }
  });

  it('restores rooms stored before there were clocks', () => {
    const fresh = createState('G', 'guest', 'w');
    const { times, limit } = restoreState(fresh, { moves: ['e2e4', 'e7e5'], role: 'host' });
    expect([times, limit]).toEqual([[0, 0], 0]);
    const resigned = restoreState(fresh, { moves: ['e2e4'], role: 'host', resigned: 'w' });
    expect(turnMs(resigned, Date.now() + 60_000)).toBe(0);
  });

  it('starts a rematch with fresh clocks and the same rules', () => {
    const [host] = opening();
    const next = startRematch({ ...stop(host, 'expired', 'b', 70_000), rematch: true, peerRematch: true }, 80_000);
    expect(next).toMatchObject({ times: [], expired: null, stoppedAt: null, limit: LIMIT });
  });

  it('keeps a watcher steady between equal snapshots', () => {
    const [host] = opening();
    const watching = merge(createState('T', 'guest', 'w', undefined, 0), toSnapshot(host, 2000), false, 2000);
    expect(watching.role).toBe('watcher');
    expect(merge(watching, toSnapshot(host, 6000), false, 6200)).toBe(watching);
  });
});

describe('time for each turn', () => {
  const TURN = 15_000;

  it('ends with whichever limit runs out first', () => {
    expect(overtime({ limit: 0, turnLimit: 0 }, 1e9, 1e9)).toBe(-Infinity);
    expect(overtime({ limit: 0, turnLimit: 10 }, 500, 12)).toBe(2);
    expect(overtime({ limit: 100, turnLimit: 50 }, 95, 10)).toBe(5);
    expect(overtime({ limit: 100, turnLimit: 50 }, 20, 40)).toBe(-10);
  });

  it('reaches the guest, and starts afresh with every move', () => {
    let [host, guest] = opening(0, TURN);
    expect(guest.turnLimit).toBe(TURN);
    expect(overrun(guest, 11_000)).toBe(-5000);
    guest = addMove(guest, 'e7e5', 11_000);
    host = merge(host, toSnapshot(guest, 11_000), false, 11_000);
    expect(overrun(host, 12_000)).toBe(-14_000);
  });

  it('accepts a loss from us only if our clock agrees', () => {
    const [host, guest] = opening(0, TURN);
    const early = stop(host, 'expired', 'b', 10_000);
    expect(merge(guest, toSnapshot(early, 10_000), false, 10_000).expired).toBeNull();
    const fair = stop(host, 'expired', 'b', 27_000);
    expect(merge(guest, toSnapshot(fair, 27_000), false, 27_000).expired).toBe('b');
  });

  it('takes back a claim when a move made within the turn arrives late', () => {
    const [host, guest] = opening(0, TURN);
    const claim = stop(host, 'expired', 'b', 27_000);
    const inTime = addMove(guest, 'e7e5', 14_000);
    expect(merge(claim, toSnapshot(inTime, 28_000), false, 28_000)).toMatchObject({ expired: null, moves: ['e2e4', 'e7e5'] });
    const late = addMove(guest, 'e7e5', 17_000);
    expect(merge(claim, toSnapshot(late, 28_000), false, 28_000).expired).toBe('b');
  });

  it('leaves time to answer a move that arrives late, even next to a claim', () => {
    const [host, guest] = opening(0, TURN);
    const unseen = { ...guest, moves: [], times: [], turnAt: 0, floorAt: 0 };
    const claim = stop(host, 'expired', 'b', 26_000);
    const late = merge(unseen, toSnapshot(claim, 41_000), false, 41_000);
    expect(late).toMatchObject({ moves: ['e2e4'], expired: null });
    expect(overrun(late, 41_000)).toBe(-10_000);
    // Later snapshots with the host's longer count do not take that time back.
    expect(overrun(merge(late, toSnapshot(host, 45_000), false, 45_000), 45_000)).toBe(-6000);
    // An answer within it counts, although the host had claimed the win.
    const answer = addMove(late, 'e7e5', 48_000);
    expect(merge(claim, toSnapshot(answer, 48_000), false, 48_000)).toMatchObject({ expired: null, moves: ['e2e4', 'e7e5'] });
  });

  it('leaves time to answer the first move of a rematch, too', () => {
    const [host, guest] = opening(0, TURN);
    // The guest asked for a rematch, and was away when it began.
    const away = { ...stop(guest, 'resigned', 'b', 2000), rematch: true };
    const next = addMove({ ...host, game: 1, moves: [], times: [] }, 'e2e4', 10_000);
    const claim = stop(next, 'expired', 'b', 36_000);
    for (const [snap, now] of [[toSnapshot(next, 30_000), 30_000], [toSnapshot(claim, 40_000), 40_000]] as const) {
      const back = merge(away, snap, false, now);
      expect(back).toMatchObject({ game: 1, moves: ['e2e4'], expired: null, stoppedAt: null });
      expect(overrun(back, now)).toBe(-10_000);
    }
    // Someone who only watches sees the game as the host does.
    const watcher = merge(createState('T', 'guest', 'w', undefined, 0), toSnapshot(claim, 40_000), false, 40_000);
    expect(watcher).toMatchObject({ role: 'watcher', expired: 'b' });
  });

  it('starts the turn over for a visitor who takes the seat', () => {
    const [host] = opening(0, TURN);
    const seated = reseat(host, 'V', 40_000);
    expect(overrun(seated, 40_000)).toBe(-TURN);
    const visitor = merge(createState('V', 'guest', 'w', undefined, 40_000), toSnapshot(seated, 40_000), false, 40_000);
    expect([visitor.role, overrun(visitor, 41_000)]).toEqual(['guest', 1000 - TURN]);
    // The host's own turn keeps running.
    const mine = { ...host, moves: ['e2e4', 'e7e5'], times: [0, 0] };
    expect(reseat(mine, 'V', 40_000).turnAt).toBe(mine.turnAt);
  });

  it('is lifted for a friend on version 1.1, whose other limit stays', () => {
    const host = createState('H', 'host', 'w', { limit: LIMIT, turnLimit: TURN, tips: true }, 0);
    const { turnLimit, style, ...old } = toSnapshot(createState('G', 'guest', 'w'));
    expect([turnLimit, style]).toEqual([0, 'classic']);
    const parsed = parseSnapshot(old);
    expect(parsed).toMatchObject({ turnLimit: null, style: 'classic' });
    expect(parsed && merge(host, parsed)).toMatchObject({ limit: LIMIT, turnLimit: 0 });
  });

  it('survives a rematch, and rooms stored before it existed', () => {
    const [host] = opening(0, TURN);
    expect(startRematch({ ...host, rematch: true, peerRematch: true }).turnLimit).toBe(TURN);
    const { turnLimit, style, ownStyle, ...old } = host;
    expect([turnLimit, style, ownStyle]).toEqual([TURN, 'classic', null]);
    expect(restoreState(createState('H', 'host', 'w'), old)).toMatchObject({ turnLimit: 0, style: 'classic', ownStyle: null });
  });
});

describe('style of an online game', () => {
  const host = createState('H', 'host', 'w', undefined, 0, 'magic');
  const guest = merge(createState('G', 'guest', 'w', undefined, 0), toSnapshot(host, 0), false, 0);

  it('gives the guest the witchcraft of the host, until the guest chooses', () => {
    expect(roomStyle(guest, 'classic')).toBe('magic');
    const chosen = { ...guest, ownStyle: 'classic' as const };
    expect(roomStyle(chosen, 'classic')).toBe('classic');
    expect(roomStyle(merge(chosen, toSnapshot(host, 0), false, 0), 'classic')).toBe('classic');
    expect(toSnapshot(chosen)).not.toHaveProperty('ownStyle');
  });

  it('leaves guests their own look when the host plays the classic one', () => {
    const plain = merge(guest, toSnapshot({ ...host, style: 'classic' }, 0), false, 0);
    expect([roomStyle(plain, 'magic'), roomStyle(plain, 'classic')]).toEqual(['magic', 'classic']);
  });

  it('takes a look picked in the menu into a game joined earlier, but not into one we host', () => {
    for (const [secret, state] of [['joined', guest], ['hosted', host]] as const) {
      storage.set(`gambit.room.${secret}`, JSON.stringify(state));
      Room.rememberStyle(secret, 'classic');
    }
    expect(Room.join('joined').state.ownStyle).toBe('classic');
    expect(Room.join('hosted').state.ownStyle).toBeNull();
  });

  it('never lets a guest change the look of the host', () => {
    const plain = { ...host, style: 'classic' as const };
    expect(roomStyle(merge(plain, toSnapshot(guest, 0), false, 0), 'magic')).toBe('classic');
  });
});
