import type { Color } from 'chess.js';

/** What the owner of a game decides before it starts. */
export interface Rules {
  /** Milliseconds each player has for the whole game. 0 means no limit. */
  limit: number;
  /** Milliseconds a player may think about a single move. 0 means no limit. */
  turnLimit: number;
  /** Whether squares where a piece could be lost are pointed out. */
  tips: boolean;
}

export const DEFAULT_RULES: Rules = { limit: 0, turnLimit: 0, tips: true };
export const MAX_LIMIT = 24 * 3600_000;

/** Time a side has spent on its finished moves. Moves alternate, White first. */
export function spent(times: readonly number[], color: Color): number {
  const first = color === 'w' ? 0 : 1;
  return times.reduce((sum, ms, i) => (i % 2 === first ? sum + ms : sum), 0);
}

/**
 * By how much a side has overrun its time, or a negative number if it has not.
 * `turn` is the time spent on one move, and `before` on all the moves before it.
 */
export function overtime({ limit, turnLimit }: Pick<Rules, 'limit' | 'turnLimit'>, before: number, turn: number): number {
  return Math.max(limit ? before + turn - limit : -Infinity, turnLimit ? turn - turnLimit : -Infinity);
}

/** Matches a list of times to a number of moves. Old saves have none. */
export function fitTimes(times: readonly number[] | null | undefined, count: number): number[] {
  return Array.from({ length: count }, (_, i) => times?.[i] ?? 0);
}

/** `m:ss`, or `h:mm:ss` from one hour on. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number): string => String(n).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = two(total % 60);
  return hours ? `${hours}:${two(minutes)}:${seconds}` : `${minutes}:${seconds}`;
}

/** Time left, rounded up so that 0:00 only shows once it has really run out. */
export const formatLeft = (ms: number): string => formatClock(Math.ceil(Math.max(0, ms) / 1000) * 1000);

/** Counts up while running, and can be paused. */
export class Stopwatch {
  private banked = 0;
  private startedAt: number | null = null;

  get ms(): number {
    return this.banked + (this.startedAt === null ? 0 : performance.now() - this.startedAt);
  }

  /** Starts over from `ms`, keeping it running or paused as it was. */
  reset(ms = 0): void {
    this.banked = ms;
    if (this.startedAt !== null) this.startedAt = performance.now();
  }

  run(on: boolean): void {
    if (on === (this.startedAt !== null)) return;
    if (on) {
      this.startedAt = performance.now();
      return;
    }
    this.banked = this.ms;
    this.startedAt = null;
  }
}
