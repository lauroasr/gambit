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
    floorAt: state.turnAt,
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
 * Adds the peer's new move. A peer can only ever be one move ahead, their own;
 * anything longer would include moves they chose for us. `catchUp` lifts that
 * for a device that has just reopened and may have lost its last save.
 */
function extend(state: RoomState, snap: Snapshot, sender: Color, catchUp: boolean, now: number): RoomState {
  const { moves: mine } = state;
  const { moves: theirs } = snap;
  // Nothing counts after a resignation, even a move that crossed it on the way.
  if (state.resigned || theirs.length <= mine.length) return state;
  if (!mine.every((move, i) => move === theirs[i])) return state;
  const single = turnAfter(mine.length) === sender && theirs.length === mine.length + 1;
  if (!(catchUp || single) || !isPlayable(theirs)) return state;
  // Versions before 1.1 send no times, so measure from here.
  const measured = [...state.times, Math.round(turnMs(state, now))];
  const times = snap.times ? [...state.times, ...snap.times.slice(mine.length)] : fitTimes(measured, theirs.length);
  // We may have claimed the win while a move made in time was still on its way. Then the move counts.
  if (state.expired) {
    const last = times[mine.length];
    if (state.expired !== sender || overtime(state, spent(times, sender) - last, last) >= 0) return state;
  }
  const floorAt = Math.min(now, Math.max(state.turnAt, answerable(state.turnLimit, now)));
  const turnAt = Math.max(floorAt, now - snap.turnMs);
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

/** Folds a peer's snapshot into this device's state. Returns the same object if nothing changed. */
export function merge(state: RoomState, snap: Snapshot, catchUp = false, now = Date.now()): RoomState {
  if (snap.from === state.id) return state;
  const next = state.role === 'host' ? mergeAsHost(state, snap, catchUp, now) : mergeAsGuest(state, snap, catchUp, now);
  return JSON.stringify(next) === JSON.stringify(state) ? state : next;
}

/** Brings a seated player up to date with the other one. */
function mergeSeated(state: RoomState, snap: Snapshot, sender: Color, catchUp: boolean, now: number): RoomState {
  const next = extend(syncTurn(state, snap, now), snap, sender, catchUp, now);
  return { ...applyEnding(next, snap, sender, now), peerRematch: snap.rematch };
}

function mergeAsHost(state: RoomState, snap: Snapshot, catchUp: boolean, now: number): RoomState {
  if (state.guest !== null && state.guest !== snap.from) return state;
  const next = { ...state, guest: snap.from };
  // A friend on a version without clocks could never lose on time, so nobody can.
  if (!snap.times) next.limit = 0;
  // The same goes for a version that does not know about time for each turn.
  if (snap.turnLimit === null) next.turnLimit = 0;
  if (snap.game !== state.game) return next;
  return startRematch(mergeSeated(next, snap, other(state.hostColor), catchUp, now), now);
}

/** Puts a new visitor in the guest's seat. The previous guest becomes a watcher, and their turn starts over. */
export function reseat(state: RoomState, guest: string, now = Date.now()): RoomState {
  if (state.role !== 'host') return state;
  const theirTurn = state.stoppedAt === null && turnAfter(state.moves.length) !== state.hostColor;
  return { ...state, guest, peerRematch: false, ...(theirTurn ? { turnAt: now, floorAt: now } : {}) };
}

function mergeAsGuest(state: RoomState, snap: Snapshot, catchUp: boolean, now: number): RoomState {
  if (snap.closed) return { ...state, closed: true };
  const role: Role = snap.guest === null || snap.guest === state.id ? 'guest' : 'watcher';
  const seatChanged = role !== state.role;
  const { limit, tips, style } = snap;
  const turnLimit = snap.turnLimit ?? 0;
  if (!state.synced || snap.game > state.game || role === 'watcher' || seatChanged) {
    if (!isPlayable(snap.moves)) return state;
    if (state.synced && snap.game < state.game) return state;
    const same = state.synced && snap.game === state.game;
    // A watcher only ever moves forward within a game.
    if (same && !seatChanged && snap.moves.length < state.moves.length) return state;
    const times = fitTimes(snap.times, snap.moves.length);
    const mine = turnAfter(snap.moves.length);
    let { expired } = snap;
    let turnAt = now - snap.turnMs;
    // The first move of a rematch may have waited for us, like any other move.
    const unseen = !same || snap.moves.length > state.moves.length;
    if (unseen && role === 'guest' && mine !== snap.hostColor && snap.moves.length) {
      turnAt = Math.max(turnAt, answerable(turnLimit, now));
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
    };
  }
  if (snap.game < state.game) return state;
  const next = { ...state, role, guest: snap.guest ?? state.guest, limit, turnLimit, tips, style };
  return mergeSeated(next, snap, state.hostColor, catchUp, now);
}

/** The host alone starts the next game, once both sides asked. Colours swap. */
export function startRematch(state: RoomState, now = Date.now()): RoomState {
  if (state.role !== 'host' || !state.rematch || !state.peerRematch) return state;
  return {
    ...state,
    hostColor: other(state.hostColor),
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
