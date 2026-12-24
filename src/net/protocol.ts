import type { Color } from 'chess.js';
import { isPlayable, other } from '../game/match';

/**
 * Both phones publish their whole view of the game, and each merges what it
 * receives. Snapshots can be lost, repeated or reordered without harm, so the
 * game survives locked screens, dropped networks and page reloads.
 */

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
  resigned: Color | null;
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
}

export function createState(id: string, role: 'host' | 'guest', hostColor: Color): RoomState {
  return {
    id,
    role,
    hostColor,
    guest: role === 'guest' ? id : null,
    game: 0,
    moves: [],
    resigned: null,
    rematch: false,
    peerRematch: false,
    closed: false,
    synced: role === 'host',
  };
}

/** The colour this device plays, or null when only watching. */
export function myColor(state: RoomState): Color | null {
  if (state.role === 'watcher') return null;
  return state.role === 'host' ? state.hostColor : other(state.hostColor);
}

export function toSnapshot(state: RoomState): Snapshot {
  const { id, hostColor, guest, game, moves, resigned, rematch, closed } = state;
  return { v: 1, from: id, hostColor, guest, game, moves, resigned, rematch, closed };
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
  };
}

/**
 * Adds the peer's new move. A peer can only ever be one move ahead, their own;
 * anything longer would include moves they chose for us. `catchUp` lifts that
 * for a device that has just reopened and may have lost its last save.
 */
function extend(state: RoomState, theirs: string[], sender: Color, catchUp: boolean): string[] {
  const mine = state.moves;
  // Nothing counts after a resignation, even a move that crossed it on the way.
  if (state.resigned || theirs.length <= mine.length) return mine;
  if (!mine.every((move, i) => move === theirs[i])) return mine;
  const sendersTurn = (mine.length % 2 === 0 ? 'w' : 'b') === sender;
  if (!catchUp && !(sendersTurn && theirs.length === mine.length + 1)) return mine;
  return isPlayable(theirs) ? theirs : mine;
}

/** Folds a peer's snapshot into this device's state. Returns the same object if nothing changed. */
export function merge(state: RoomState, snap: Snapshot, catchUp = false): RoomState {
  if (snap.from === state.id) return state;
  const next = state.role === 'host' ? mergeAsHost(state, snap, catchUp) : mergeAsGuest(state, snap, catchUp);
  return JSON.stringify(next) === JSON.stringify(state) ? state : next;
}

function mergeAsHost(state: RoomState, snap: Snapshot, catchUp: boolean): RoomState {
  if (state.guest !== null && state.guest !== snap.from) return state;
  const next = { ...state, guest: snap.from };
  if (snap.game !== state.game) return next;
  next.moves = extend(state, snap.moves, other(state.hostColor), catchUp);
  // Players may only resign for themselves.
  if (snap.resigned === other(state.hostColor)) next.resigned ??= snap.resigned;
  next.peerRematch = snap.rematch;
  return startRematch(next);
}

/** Puts a new visitor in the guest's seat. The previous guest becomes a watcher. */
export function reseat(state: RoomState, guest: string): RoomState {
  return state.role === 'host' ? { ...state, guest, peerRematch: false } : state;
}

function mergeAsGuest(state: RoomState, snap: Snapshot, catchUp: boolean): RoomState {
  if (snap.closed) return { ...state, closed: true };
  const role: Role = snap.guest === null || snap.guest === state.id ? 'guest' : 'watcher';
  const seatChanged = role !== state.role;
  if (!state.synced || snap.game > state.game || role === 'watcher' || seatChanged) {
    if (!isPlayable(snap.moves)) return state;
    if (state.synced && snap.game < state.game) return state;
    // A watcher only ever moves forward within a game.
    const older = snap.game === state.game && snap.moves.length < state.moves.length;
    if (state.synced && !seatChanged && older) return state;
    return {
      ...state,
      role,
      hostColor: snap.hostColor,
      guest: snap.guest,
      game: snap.game,
      moves: snap.moves,
      resigned: snap.resigned,
      rematch: false,
      peerRematch: snap.rematch,
      synced: true,
    };
  }
  if (snap.game < state.game) return state;
  const guest = snap.guest ?? state.guest;
  const next = { ...state, role, guest, moves: extend(state, snap.moves, state.hostColor, catchUp), peerRematch: snap.rematch };
  if (snap.resigned === state.hostColor) next.resigned ??= snap.resigned;
  return next;
}

/** The host alone starts the next game, once both sides asked. Colours swap. */
export function startRematch(state: RoomState): RoomState {
  if (state.role !== 'host' || !state.rematch || !state.peerRematch) return state;
  return {
    ...state,
    hostColor: other(state.hostColor),
    game: state.game + 1,
    moves: [],
    resigned: null,
    rematch: false,
    peerRematch: false,
  };
}
