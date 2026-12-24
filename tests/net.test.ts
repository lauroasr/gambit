import { describe, expect, it } from 'vitest';
import { type RoomState, createState, merge, myColor, parseSnapshot, reseat, startRematch, toSnapshot } from '../src/net/protocol';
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

  it('lets a device that lost its last save catch up', () => {
    const host = merge(createState('H', 'host', 'w'), toSnapshot(createState('G', 'guest', 'w')));
    const ahead = { ...toSnapshot(createState('G', 'guest', 'w')), moves: line.slice(0, 2) };
    expect(merge(host, ahead, true).moves).toEqual(line.slice(0, 2));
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
