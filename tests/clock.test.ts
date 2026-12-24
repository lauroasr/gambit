import { describe, expect, it } from 'vitest';
import { fitTimes, formatClock, formatLeft, spent } from '../src/game/clock';
import { Match } from '../src/game/match';
import {
  type RoomState,
  addMove,
  createState,
  deliver,
  merge,
  overrun,
  parseSnapshot,
  restoreState,
  startRematch,
  stop,
  toSnapshot,
  turnMs,
} from '../src/net/protocol';

const LIMIT = 60_000;
/** Two seated players with a minute each. The host plays White and has moved at 1000. */
const opening = (limit = LIMIT): [RoomState, RoomState] => {
  let host = createState('H', 'host', 'w', { limit, tips: true }, 0);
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
    const host = createState('H', 'host', 'w', { limit: LIMIT, tips: false }, 0);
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
    for (const bad of [{ times: [] }, { times: [-1] }, { times: ['1'] }, { turnMs: NaN }, { limit: 1e12 }, { expired: 'x' }]) {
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
