import type { Color } from 'chess.js';
import { DEFAULT_RULES, MAX_LIMIT, type Rules, fitTimes, overtime, spent } from '../game/clock';
import { isPlayable, other } from '../game/match';
import type { Style } from '../scene/style';

/**
 * Both phones publish their whole view of the game, and each merges what it
 * receives. Snapshots can be lost, repeated or reordered without harm, so the
 * game survives locked screens, dropped networks and page reloads.
 */

/** Clocks on two phones may differ by this much before they are corrected. */
const DRIFT_MS = 2500;
/** Time left to answer a move that arrives late, so nobody loses a turn before seeing it. */
const ANSWER_MS = 10_000;

export type Role = 'host' | 'guest' | 'watcher';

export interface RoomState {
  id: string;
  role: Role;
  hostColor: Color;
  /** The one guest the host accepted. */
  guest: string | null;
  /** Rises by one with each rematch. */
  game: number;
  moves: string[];
  /** How long each move took, as measured by whoever played it. */
  times: number[];
  /** When the current turn began, by this device's clock. */
  turnAt: number;
  /** The current turn cannot have begun before this, whatever a peer says. */
  floorAt: number;
  /** Our last move could not be sent yet, so the friend's turn has not really begun. */
  unsent: boolean;
  /** When the clocks stopped because someone resigned or ran out of time. */
  stoppedAt: number | null;
  resigned: Color | null;
  /** The side that ran out of time. */
  expired: Color | null;
  /** Set by the host. */
  limit: number;
  /** Set by the host. */
  turnLimit: number;
  /** Set by the host. */
  tips: boolean;
  /** How the host's table looks. */
  style: Style;
  /** The look this device chose for this game, if it did. Never sent. */
  ownStyle: Style | null;
  rematch: boolean;
  peerRematch: boolean;
  /** The host withdrew the invite. */
  closed: boolean;
  /** False for a guest until the host's first snapshot arrives. */
  synced: boolean;
  /** This guest's own view of the game, kept while the host has someone else in the seat. */
  seat: RoomState | null;
}

export interface Snapshot {
  v: 1;
  from: string;
  hostColor: Color;
  guest: string | null;
  game: number;
  moves: string[];
  resigned: Color | null;
  rematch: boolean;
  closed: boolean;
  /** The fields below are missing from versions before 1.1. `times` is then null. */
  times: number[] | null;
  /** How long the current turn has lasted. A duration, so clocks need not agree. */
  turnMs: number;
  expired: Color | null;
  limit: number;
  tips: boolean;
  /** Missing from versions before 1.2, and then null. */
  turnLimit: number | null;
  /** Missing from versions before 1.2. */
  style: Style;
}

export function createState(
  id: string,
  role: 'host' | 'guest',
  hostColor: Color,
  rules: Rules = DEFAULT_RULES,
  now = Date.now(),
  style: Style = 'classic',
): RoomState {
  return {
    id,
    role,
    hostColor,
    guest: role === 'guest' ? id : null,
    game: 0,
    moves: [],
    times: [],
    turnAt: now,
    floorAt: now,
    unsent: false,
    stoppedAt: null,
    resigned: null,
    expired: null,
    limit: rules.limit,
    turnLimit: rules.turnLimit,
    tips: rules.tips,
    style,
    ownStyle: null,
    rematch: false,
    peerRematch: false,
    closed: false,
    synced: role === 'host',
    seat: null,
  };
}

/** Reads a stored state, filling in what older versions did not keep. */
export function restoreState(fresh: RoomState, saved: Partial<RoomState>): RoomState {
  const state = { ...fresh, ...saved };
  const over = state.resigned !== null || state.expired !== null;
  return {
    ...state,
    times: fitTimes(state.times, state.moves.length),
    stoppedAt: state.stoppedAt ?? (over ? state.turnAt : null),
  };
}

/** The colour this device plays, or null when only watching. */
export function myColor(state: RoomState): Color | null {
  if (state.role === 'watcher') return null;
  return state.role === 'host' ? state.hostColor : other(state.hostColor);
}

/** The side whose turn it is after `count` moves. */
const turnAfter = (count: number): Color => (count % 2 === 0 ? 'w' : 'b');

/** How long the current turn has lasted. The clocks start with the first move. */
export function turnMs(state: RoomState, now = Date.now()): number {
  return state.moves.length ? Math.max(0, (state.stoppedAt ?? now) - state.turnAt) : 0;
}

/** By how much the side to move has overrun its time, or a negative number if it has not. */
export function overrun(state: RoomState, now = Date.now()): number {
  return overtime(state, spent(state.times, turnAfter(state.moves.length)), turnMs(state, now));
}

/** The look this device should use for a room. A guest starts with the host's witchcraft, and may still choose. */
export function roomStyle(state: RoomState, saved: Style): Style {
  if (state.role === 'host') return state.style;
  return state.ownStyle ?? (state.style === 'magic' ? 'magic' : saved);
}

/** Adds a move of this device's player, with the time it took. */
export function addMove(state: RoomState, uci: string, now = Date.now(), unsent = false): RoomState {
  return {
    ...state,
    unsent,
    moves: [...state.moves, uci],
    times: [...state.times, Math.round(turnMs(state, now))],
    floorAt: now,
    turnAt: now,
  };
}

/** Starts the friend's turn once a move made without a connection can finally reach them. */
export function deliver(state: RoomState, now = Date.now()): RoomState {
  if (!state.unsent) return state;
  return state.stoppedAt === null ? { ...state, unsent: false, turnAt: now, floorAt: now } : { ...state, unsent: false };
}

/** Ends the game by resignation or on time, and stops the clocks. */
export function stop(state: RoomState, how: 'resigned' | 'expired', color: Color, now = Date.now()): RoomState {
  return { ...state, [how]: color, stoppedAt: state.stoppedAt ?? now };
}

export function toSnapshot(state: RoomState, now = Date.now()): Snapshot {
  const { id, hostColor, guest, game, moves, resigned, rematch, closed, times, expired, limit, turnLimit, tips, style } = state;
  const running = Math.round(turnMs(state, now));
  return {
    v: 1, from: id, hostColor, guest, game, moves, resigned, rematch, closed, times, turnMs: running, expired, limit, turnLimit, tips, style,
  };
}

/** Checks untrusted JSON from the network. Returns null for anything malformed. */
export function parseSnapshot(value: unknown): Snapshot | null {
  if (typeof value !== 'object' || value === null) return null;
  const s = value as Record<string, unknown>;
  const isColor = (c: unknown): c is Color => c === 'w' || c === 'b';
  if (s.v !== 1 || typeof s.from !== 'string' || !isColor(s.hostColor)) return null;
  if (s.guest !== null && typeof s.guest !== 'string') return null;
  if (!Number.isInteger(s.game) || (s.game as number) < 0) return null;
  if (s.resigned !== null && !isColor(s.resigned)) return null;
  if (!Array.isArray(s.moves) || s.moves.length > 1200) return null;
  if (!s.moves.every((m) => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m))) return null;
  const isTime = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  if (s.expired !== undefined && s.expired !== null && !isColor(s.expired)) return null;
  if (s.limit !== undefined && !(isTime(s.limit) && s.limit <= MAX_LIMIT)) return null;
  if (s.turnLimit !== undefined && !(isTime(s.turnLimit) && s.turnLimit <= MAX_LIMIT)) return null;
  if (s.turnMs !== undefined && !isTime(s.turnMs)) return null;
  const { times } = s;
  if (times !== undefined && times !== null) {
    if (!Array.isArray(times) || times.length !== s.moves.length || !times.every(isTime)) return null;
  }
  return {
    v: 1,
    from: s.from,
    hostColor: s.hostColor,
    guest: s.guest as string | null,
    game: s.game as number,
    moves: s.moves as string[],
    resigned: s.resigned as Color | null,
    rematch: s.rematch === true,
    closed: s.closed === true,
    times: (times as number[] | null | undefined) ?? null,
    turnMs: (s.turnMs as number | undefined) ?? 0,
    expired: (s.expired as Color | null | undefined) ?? null,
    limit: (s.limit as number | undefined) ?? 0,
    tips: s.tips !== false,
    turnLimit: (s.turnLimit as number | undefined) ?? null,
    style: s.style === 'magic' ? 'magic' : 'classic',
  };
}

/** The earliest a turn may have begun for a player who only now sees the move before it, however late that move is. */
const answerable = (turnLimit: number, now: number): number =>
  turnLimit ? now - Math.max(0, turnLimit - ANSWER_MS) : -Infinity;

/**
 * Adds the peer's new move, and nothing after it: anything further would include
 * moves they chose for us. A device that lost its last save sees them ahead by
 * more, and gets the rest as its player makes the lost moves again.
 *
 * The turn cannot have begun before `caughtUpAt`, or that move would have been here by then.
 */
function extend(state: RoomState, snap: Snapshot, sender: Color, now: number, caughtUpAt: number): RoomState {
  const { moves: mine } = state;
  const theirs = snap.moves.slice(0, mine.length + 1);
  // Nothing counts after a resignation, even a move that crossed it on the way.
  if (state.resigned || theirs.length <= mine.length || turnAfter(mine.length) !== sender) return state;
  if (!mine.every((move, i) => move === theirs[i]) || !isPlayable(theirs)) return state;
  // Versions before 1.1 send no times, so measure from here.
  const last = snap.times ? snap.times[mine.length] : Math.round(turnMs(state, now));
  const times = [...state.times, last];
  // We may have claimed the win while a move made in time was still on its way. Then the move counts.
  if (state.expired) {
    if (state.expired !== sender || overtime(state, spent(state.times, sender), last) >= 0) return state;
  }
  const floorAt = Math.min(now, Math.max(state.turnAt, caughtUpAt, answerable(state.turnLimit, now)));
  // Their count is for the turn after their last move, which may not be this one.
  const turnAt = Math.max(floorAt, now - (snap.moves.length === theirs.length ? snap.turnMs : 0));
  const revived = state.expired ? { expired: null, stoppedAt: null, rematch: false } : {};
  return { ...state, ...revived, moves: theirs, times, floorAt, turnAt };
}

/** Takes the longer of both views of the current turn, so a phone that slept catches up. */
function syncTurn(state: RoomState, snap: Snapshot, now: number): RoomState {
  if (state.stoppedAt !== null || snap.moves.length !== state.moves.length) return state;
  const turnAt = Math.max(state.floorAt, now - snap.turnMs);
  return turnAt < state.turnAt - DRIFT_MS ? { ...state, turnAt } : state;
}

/**
 * Applies the peer giving up or running out of time. Players may only resign
 * for themselves. They may say that our time is up, but only if our own clock
 * agrees and they have seen all our moves.
 */
function applyEnding(state: RoomState, snap: Snapshot, sender: Color, now: number): RoomState {
  let next = state;
  if (snap.resigned === sender && !next.resigned) next = stop(next, 'resigned', sender, now);
  const current = snap.moves.length === next.moves.length && snap.expired === turnAfter(next.moves.length);
  if (current && !next.expired && (next.limit || next.turnLimit) && (snap.expired === sender || overrun(next, now) >= 0)) {
    next = stop(next, 'expired', snap.expired as Color, now);
  }
  return next;
}

/**
 * Folds a peer's snapshot into this device's state. Returns the same object if nothing changed.
 * `caughtUpAt` is the last moment by which any move of the peer would have reached this device.
 */
export function merge(state: RoomState, snap: Snapshot, now = Date.now(), caughtUpAt = -Infinity): RoomState {
  if (snap.from === state.id) return state;
  const next = state.role === 'host' ? mergeAsHost(state, snap, now, caughtUpAt) : mergeAsGuest(state, snap, now, caughtUpAt);
  return JSON.stringify(next) === JSON.stringify(state) ? state : next;
}

/** Brings a seated player up to date with the other one. */
function mergeSeated(state: RoomState, snap: Snapshot, sender: Color, now: number, caughtUpAt: number): RoomState {
  const next = extend(syncTurn(state, snap, now), snap, sender, now, caughtUpAt);
  return { ...applyEnding(next, snap, sender, now), peerRematch: snap.rematch };
}

function mergeAsHost(state: RoomState, snap: Snapshot, now: number, caughtUpAt: number): RoomState {
  if (state.guest !== null && state.guest !== snap.from) return state;
  const next = { ...state, guest: snap.from };
  // A friend on a version without clocks could never lose on time, so nobody can.
  if (!snap.times) next.limit = 0;
  // The same goes for a version that does not know about time for each turn.
  if (snap.turnLimit === null) next.turnLimit = 0;
  if (snap.game !== state.game) return next;
  return startRematch(mergeSeated(next, snap, other(state.hostColor), now, caughtUpAt), now);
}

/** Puts a new visitor in the guest's seat. The previous guest becomes a watcher, and their turn starts over. */
export function reseat(state: RoomState, guest: string, now = Date.now()): RoomState {
  if (state.role !== 'host') return state;
  const theirTurn = state.stoppedAt === null && turnAfter(state.moves.length) !== state.hostColor;
  return { ...state, guest, peerRematch: false, ...(theirTurn ? { turnAt: now, floorAt: now } : {}) };
}

function mergeAsGuest(state: RoomState, snap: Snapshot, now: number, caughtUpAt: number): RoomState {
  if (snap.closed) return { ...state, closed: true };
  const role: Role = snap.guest === null || snap.guest === state.id ? 'guest' : 'watcher';
  if (role === 'guest' && state.seat) return mergeFromHost(returnToSeat(state, state.seat, snap, now), snap, now, caughtUpAt);
  if (role === 'guest' && state.role === 'guest' && state.synced) return mergeFromHost(state, snap, now, caughtUpAt);

  // What is left are watchers, and guests who have no game of their own here yet. They take the host's word.
  const seatChanged = role !== state.role;
  const { limit, tips, style } = snap;
  const turnLimit = snap.turnLimit ?? 0;
  if (!isPlayable(snap.moves)) return state;
  if (state.synced && snap.game < state.game) return state;
  const same = state.synced && snap.game === state.game;
  // A watcher only ever moves forward within a game.
  if (same && !seatChanged && snap.moves.length < state.moves.length) return state;
  const times = fitTimes(snap.times, snap.moves.length);
  const mine = turnAfter(snap.moves.length);
  let { expired } = snap;
  let turnAt = now - snap.turnMs;
  if (role === 'guest' && mine !== snap.hostColor && snap.moves.length) {
    // A guest who has just opened the link is not charged for the time before that.
    const openedAt = state.synced ? -Infinity : state.turnAt;
    const unseen = !same || snap.moves.length > state.moves.length;
    const floorAt = Math.max(caughtUpAt, openedAt, unseen ? answerable(turnLimit, now) : -Infinity);
    turnAt = Math.max(turnAt, Math.min(now, floorAt));
    if (expired === mine && overtime({ limit, turnLimit }, spent(times, mine), now - turnAt) < 0) expired = null;
  }
  const over = snap.resigned !== null || expired !== null;
  // Snapshots repeat every few seconds; only a real difference is worth redrawing.
  // Versions before 1.1 do not say how long the turn has lasted.
  const steady = !snap.times || Math.abs(turnAt - state.turnAt) < DRIFT_MS || (over && state.stoppedAt !== null);
  if (same && snap.moves.length === state.moves.length && steady) ({ turnAt } = state);
  return {
    ...state,
    role,
    hostColor: snap.hostColor,
    guest: snap.guest,
    game: snap.game,
    moves: snap.moves,
    times,
    turnAt,
    floorAt: turnAt,
    stoppedAt: over ? (state.stoppedAt ?? now) : null,
    resigned: snap.resigned,
    expired,
    limit,
    turnLimit,
    tips,
    style,
    rematch: false,
    peerRematch: snap.rematch,
    synced: true,
    seat: ownsSeat(state) ? state : state.seat,
  };
}

/** True for a guest with a game to lose: the host has named them, or they have played. Two may open a new invite at once. */
const ownsSeat = (state: RoomState): boolean =>
  state.role === 'guest' && state.synced && (state.guest === state.id || state.moves.length > 1);

/** Gives a guest back the game they had, whatever was played meanwhile. The host starts their turn over, as in `reseat`. */
function returnToSeat(state: RoomState, seat: RoomState, snap: Snapshot, now: number): RoomState {
  const back = { ...seat, ownStyle: state.ownStyle };
  if (seat.stoppedAt !== null || turnAfter(seat.moves.length) === seat.hostColor) return back;
  const turnAt = Math.max(seat.turnAt, now - snap.turnMs);
  return { ...back, turnAt, floorAt: turnAt };
}

/**
 * Follows the host as the seated guest. The host decides the look and the tips,
 * but may only lift a limit, never set one, and may only start the one new game
 * that this guest asked for.
 */
function mergeFromHost(state: RoomState, snap: Snapshot, now: number, caughtUpAt: number): RoomState {
  if (snap.game < state.game) return state;
  if (snap.game > state.game && !(state.rematch && snap.game === state.game + 1)) return state;
  const current = snap.game === state.game ? state : nextGame(state, snap.hostColor, state.stoppedAt ?? state.turnAt);
  const next = {
    ...current,
    guest: snap.guest ?? state.guest,
    limit: snap.limit ? state.limit : 0,
    turnLimit: snap.turnLimit ? state.turnLimit : 0,
    tips: snap.tips,
    style: snap.style,
  };
  return mergeSeated(next, snap, next.hostColor, now, caughtUpAt);
}

/** An empty board under the same rules, which cannot have been set up before `now`. */
function nextGame(state: RoomState, hostColor: Color, now: number): RoomState {
  return {
    ...state,
    hostColor,
    game: state.game + 1,
    moves: [],
    times: [],
    turnAt: now,
    floorAt: now,
    stoppedAt: null,
    resigned: null,
    expired: null,
    rematch: false,
    peerRematch: false,
  };
}

/** The host alone starts the next game, once both sides asked. Colours swap. */
export function startRematch(state: RoomState, now = Date.now()): RoomState {
  if (state.role !== 'host' || !state.rematch || !state.peerRematch) return state;
  return nextGame(state, other(state.hostColor), now);
}
