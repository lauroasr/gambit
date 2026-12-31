import { describe, expect, it } from 'vitest';
import {
  type RoomState,
  addMove,
  createState,
  merge,
  myColor,
  parseSnapshot,
  reseat,
  startRematch,
  toSnapshot,
  turnMs,
} from '../src/net/protocol';
import { createSecret, deriveKeys, isSecret, open, seal } from '../src/net/secret';

const pair = (): [RoomState, RoomState] => {
  let host = createState('H', 'host', 'b');
  let guest = createState('G', 'guest', 'w');
  host = merge(host, toSnapshot(guest));
  guest = merge(guest, toSnapshot(host));
  return [host, guest];
};
const play = (state: RoomState, uci: string): RoomState => ({ ...state, moves: [...state.moves, uci] });

describe('room protocol', () => {
  it('seats the guest opposite the host', () => {
    const [host, guest] = pair();
    expect([myColor(host), myColor(guest)]).toEqual(['b', 'w']);
    expect(guest.synced).toBe(true);
  });

  it('tells the guest once the host has seated them', () => {
    let host = createState('H', 'host', 'w');
    let guest = merge(createState('G', 'guest', 'w'), toSnapshot(host));
    expect(guest.guest).toBeNull();
    host = merge(host, toSnapshot(guest));
    guest = merge(guest, toSnapshot(host));
    expect(guest).toMatchObject({ guest: 'G', role: 'guest' });
  });

  it('exchanges moves and ignores stale or repeated snapshots', () => {
    let [host, guest] = pair();
    const stale = toSnapshot(guest);
    guest = play(guest, 'e2e4');
    host = merge(host, toSnapshot(guest));
    expect(host.moves).toEqual(['e2e4']);
    expect(merge(host, stale)).toBe(host);
    expect(merge(host, toSnapshot(guest))).toBe(host);
  });

  it('rejects illegal and rewritten histories', () => {
    const [host, guest] = pair();
    expect(merge(host, toSnapshot(play(guest, 'e2e5'))).moves).toEqual([]);
    const ahead = play(play(host, 'e2e4'), 'e7e5');
    const rewrite = { ...toSnapshot(guest), moves: ['d2d4', 'd7d5', 'c2c4'] };
    expect(merge(ahead, rewrite).moves).toEqual(['e2e4', 'e7e5']);
  });

  it('makes a third visitor a watcher who follows the game', () => {
    let [host] = pair();
    let third = merge(createState('T', 'guest', 'w'), toSnapshot(host));
    expect(third.role).toBe('watcher');
    expect(myColor(third)).toBeNull();
    expect(merge(host, toSnapshot(third))).toBe(host);
    host = play(host, 'e2e4');
    third = merge(third, toSnapshot(host));
    expect(third.moves).toEqual(['e2e4']);
  });

  it('lets players resign only for themselves', () => {
    const [host, guest] = pair();
    expect(merge(host, { ...toSnapshot(guest), resigned: 'b' }).resigned).toBeNull();
    expect(merge(host, { ...toSnapshot(guest), resigned: 'w' }).resigned).toBe('w');
  });

  it('starts a rematch once both ask, and swaps colours', () => {
    let [host, guest] = pair();
    guest = { ...guest, moves: ['e2e4'], resigned: 'w', rematch: true };
    host = merge(host, toSnapshot(guest));
    expect(host.game).toBe(0);
    host = startRematch({ ...host, rematch: true });
    guest = merge(guest, toSnapshot(host));
    expect(guest).toMatchObject({ game: 1, moves: [], resigned: null, rematch: false });
    expect([myColor(host), myColor(guest)]).toEqual(['w', 'b']);
  });

  it('parses only well-formed snapshots', () => {
    const [host] = pair();
    expect(parseSnapshot(JSON.parse(JSON.stringify(toSnapshot(host))))).toEqual(toSnapshot(host));
    for (const bad of [null, 1, {}, { ...toSnapshot(host), moves: ['x'] }, { ...toSnapshot(host), hostColor: 'r' }]) {
      expect(parseSnapshot(bad)).toBeNull();
    }
  });
});

describe('room protocol, after review', () => {
  const line = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];

  it('never lets a peer play your moves', () => {
    const host = merge(createState('H', 'host', 'w'), toSnapshot(createState('G', 'guest', 'w')));
    const forged = { ...toSnapshot(createState('G', 'guest', 'w')), moves: line };
    expect(merge(host, forged).moves).toEqual([]);
    expect(merge(host, { ...forged, moves: ['f2f3'] }).moves).toEqual([]);
    expect(merge(play(host, 'f2f3'), { ...forged, moves: line.slice(0, 2) }).moves).toEqual(line.slice(0, 2));
  });

  it('lets a device that lost its last saves catch up, as its player makes the lost moves again', () => {
    const host = merge(createState('H', 'host', 'b'), toSnapshot(createState('G', 'guest', 'w')));
    const ahead = { ...toSnapshot(createState('G', 'guest', 'w')), moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'], times: [0, 1, 2, 3, 4] };
    let back = merge(host, ahead);
    expect(back).toMatchObject({ moves: ['e2e4'], times: [0] });
    back = merge(play(back, 'e7e5'), ahead);
    expect(back.moves).toEqual(ahead.moves.slice(0, 3));
    expect(merge(play(back, 'b8c6'), ahead).moves).toEqual(ahead.moves);
  });

  it('ignores a move that crossed a resignation', () => {
    let [host, guest] = pair();
    guest = play(guest, 'e2e4');
    host = { ...host, resigned: 'b' };
    expect(merge(host, toSnapshot(guest)).moves).toEqual([]);
    expect(merge(guest, toSnapshot(host))).toMatchObject({ resigned: 'b', moves: ['e2e4'] });
  });

  it('hands the seat to a visitor, and unseats the old guest even if ahead', () => {
    let [host, guest] = pair();
    let visitor = merge(createState('V', 'guest', 'w'), toSnapshot(host));
    expect(visitor.role).toBe('watcher');
    guest = play(guest, 'e2e4');
    host = reseat(host, 'V');
    visitor = merge(visitor, toSnapshot(host));
    expect([visitor.role, myColor(visitor)]).toEqual(['guest', 'w']);
    guest = merge(guest, toSnapshot(host));
    expect(guest).toMatchObject({ role: 'watcher', moves: [] });
    host = merge(host, toSnapshot(play(visitor, 'd2d4')));
    expect(host.moves).toEqual(['d2d4']);
  });

  it('tells a late guest that the invite was cancelled', () => {
    const host = { ...createState('H', 'host', 'w'), closed: true };
    expect(merge(createState('G', 'guest', 'w'), toSnapshot(host))).toMatchObject({ closed: true, synced: false });
  });
});

describe('a host who does not play fair', () => {
  const rules = { limit: 300_000, turnLimit: 60_000, tips: true };
  /** A game in progress, seen by the guest, who plays Black and has the move. */
  const midGame = (): [RoomState, RoomState] => {
    let host = createState('H', 'host', 'w', rules);
    let guest = merge(createState('G', 'guest', 'w'), toSnapshot(host));
    host = merge(host, toSnapshot(guest));
    guest = merge(guest, toSnapshot(host));
    for (const [white, black] of [['e2e4', 'e7e5'], ['g1f3', 'b8c6']]) {
      host = addMove(host, white);
      guest = addMove(merge(guest, toSnapshot(host)), black);
      host = merge(host, toSnapshot(guest));
    }
    host = addMove(host, 'f1c4');
    guest = merge(guest, toSnapshot(host));
    expect(guest.moves).toHaveLength(5);
    return [host, guest];
  };
  const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];

  it('cannot tighten the limits of a game, only lift them', () => {
    const [host, guest] = midGame();
    const tight = { ...toSnapshot(host), limit: 1, turnLimit: 1, expired: 'b' as const };
    expect(merge(guest, tight)).toMatchObject({ limit: 300_000, turnLimit: 60_000, expired: null });
    expect(merge(guest, { ...tight, limit: 0 })).toMatchObject({ limit: 0, turnLimit: 60_000 });
    const lifted = merge(guest, { ...toSnapshot(host), limit: 0, turnLimit: null });
    expect(lifted).toMatchObject({ limit: 0, turnLimit: 0 });
    expect(merge(lifted, tight)).toMatchObject({ limit: 0, turnLimit: 0, expired: null });
  });

  it('cannot start a game the guest did not ask for', () => {
    const [host, guest] = midGame();
    for (const next of [{ moves: [], times: [] }, { moves: mate, times: [0, 0, 0, 0] }, { resigned: 'b' as const }]) {
      expect(merge(guest, { ...toSnapshot(host), game: 1, ...next })).toBe(guest);
    }
    const over = { ...guest, resigned: 'b' as const };
    expect(merge(over, { ...toSnapshot(host), game: 1, moves: [], times: [] })).toBe(over);
  });

  it('starts only the next game after a rematch request, with nothing played or lost for the guest', () => {
    const [host, guest] = midGame();
    const asked: RoomState = { ...guest, resigned: 'b', stoppedAt: Date.now(), rematch: true };
    const next = { ...toSnapshot(host), game: 1, hostColor: 'b' as const, moves: [], times: [] };
    expect(merge(asked, { ...next, game: 2 })).toBe(asked);
    const empty = { game: 1, moves: [], resigned: null, expired: null, limit: 300_000, rematch: false };
    expect(merge(asked, { ...next, resigned: 'w', limit: 1 })).toMatchObject(empty);
    expect(merge(asked, { ...next, expired: 'w' })).toMatchObject(empty);
    expect(merge(asked, { ...next, moves: mate, times: [0, 0, 0, 0] })).toMatchObject(empty);
    const white = { ...next, hostColor: 'w' as const, moves: mate, times: [0, 0, 0, 0], resigned: 'b' as const };
    expect(merge(asked, white)).toMatchObject({ game: 1, moves: ['f2f3'], resigned: null });
    // One request is good for one game.
    const playing = merge(asked, next);
    expect(merge(playing, { ...next, game: 2 })).toBe(playing);
  });

  it('cannot rewrite the game by giving the seat away and back', () => {
    const [host, guest] = midGame();
    const forgeries = [
      { moves: mate, times: [0, 0, 0, 0] },
      { moves: [...host.moves, 'f7f6', 'c4g8'], times: [0, 0, 0, 0, 0, 0, 0] },
      { moves: [], times: [] },
      { resigned: 'b' as const },
      { expired: 'b' as const },
      { limit: 1, turnLimit: 1 },
      { game: 1, moves: [], times: [] },
    ];
    for (const forged of forgeries) {
      const unseated = merge(guest, { ...toSnapshot(host), ...forged, guest: 'X' });
      expect(unseated.role).toBe('watcher');
      const back = merge(unseated, { ...toSnapshot(host), ...forged, guest: 'G' });
      expect(back).toMatchObject({ role: 'guest', game: 0, moves: guest.moves, resigned: null, expired: null, limit: 300_000, seat: null });
    }
  });

  it('cannot do so either by never naming the guest', () => {
    const [host, guest] = midGame();
    const unnamed = { ...guest, guest: null };
    const unseated = merge(unnamed, { ...toSnapshot(host), guest: 'X', moves: mate, times: [0, 0, 0, 0] });
    expect(merge(unseated, { ...toSnapshot(host), guest: 'G', moves: mate, times: [0, 0, 0, 0] }).moves).toEqual(guest.moves);
  });

  it('is believed by watchers, and by a visitor who had no game here yet', () => {
    const [host] = midGame();
    const lost = { ...toSnapshot(host), resigned: 'b' as const, game: 3 };
    const watcher = merge(createState('T', 'guest', 'w'), lost);
    expect(watcher).toMatchObject({ role: 'watcher', resigned: 'b', game: 3, moves: host.moves });
    expect(merge(watcher, { ...lost, guest: 'T' })).toMatchObject({ role: 'guest', resigned: 'b', moves: host.moves });
    expect(merge(createState('N', 'guest', 'w'), { ...toSnapshot(host), guest: 'N' }).moves).toEqual(host.moves);
  });

  it('lets a guest back in who lost the seat for a while, with their turn started over', () => {
    const [host, guest] = midGame();
    const slow = { ...guest, turnAt: guest.turnAt - 50_000, floorAt: guest.floorAt - 50_000 };
    const watching = merge(slow, toSnapshot(reseat(host, 'V')));
    expect(watching.role).toBe('watcher');
    const back = merge(watching, toSnapshot(reseat(reseat(host, 'V'), 'G')));
    expect(back).toMatchObject({ role: 'guest', moves: guest.moves });
    expect(turnMs(back)).toBeLessThan(5000);
    expect(merge(host, toSnapshot(addMove(back, 'g8f6'))).moves).toHaveLength(6);
  });

  it('takes a second visitor, who opened the invite just too late, as a newcomer', () => {
    let host = createState('H', 'host', 'w');
    let late = merge(createState('L', 'guest', 'w'), toSnapshot(host));
    expect(late.role).toBe('guest');
    host = { ...addMove(merge(host, toSnapshot(createState('G', 'guest', 'w'))), 'e2e4'), moves: ['e2e4', 'e7e5'], times: [0, 0] };
    late = merge(late, toSnapshot(host));
    expect(late).toMatchObject({ role: 'watcher', seat: null });
    expect(merge(late, toSnapshot(reseat(host, 'L')))).toMatchObject({ role: 'guest', moves: ['e2e4', 'e7e5'] });
  });
});

describe('secrets', () => {
  it('round-trips messages, and rejects other rooms and topics', async () => {
    const secret = createSecret();
    expect(isSecret(secret)).toBe(true);
    const { key, topic } = await deriveKeys(secret);
    const message = await seal(key, topic, { hello: 1 });
    expect(await open(key, topic, message)).toEqual({ hello: 1 });
    expect(await open(key, `${topic}/x`, message)).toBeNull();
    const stranger = await deriveKeys(createSecret());
    expect(stranger.topic).not.toBe(topic);
    expect(await open(stranger.key, topic, message)).toBeNull();
  });
});
