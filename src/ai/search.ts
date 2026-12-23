import {
  KING,
  type Move,
  PIECE_VALUE,
  Position,
  QUEEN,
  moveCaptured,
  moveFrom,
  movePromo,
  moveTo,
  moveToUci,
} from './position';

export type Level = 'easy' | 'medium' | 'hard';

interface LevelConfig {
  depth: number;
  timeMs: number;
  /** Random centipawns added to each root move, so weaker levels misjudge. */
  noise: number;
  /** Chance of playing any legal move at all. */
  blunder: number;
}

export const LEVELS: Record<Level, LevelConfig> = {
  easy: { depth: 1, timeMs: 500, noise: 140, blunder: 0.18 },
  medium: { depth: 2, timeMs: 1500, noise: 60, blunder: 0 },
  hard: { depth: 32, timeMs: 1600, noise: 0, blunder: 0 },
};

export interface SearchResult {
  move: string;
  /** Centipawns for the side to move. */
  score: number;
  depth: number;
}

const MATE = 30_000;
const INF = 32_000;
const TT_SIZE = 1 << 19;
const EXACT = 1;
const LOWER = 2;
const UPPER = 3;

class TimeUp extends Error {}

/** Iterative-deepening alpha-beta searcher. Keep one instance to reuse its table. */
export class Searcher {
  private readonly ttKey = new Int32Array(TT_SIZE);
  private readonly ttMove = new Int32Array(TT_SIZE);
  private readonly ttScore = new Int16Array(TT_SIZE);
  /** Depth in the high bits, bound type in the low two. */
  private readonly ttInfo = new Int16Array(TT_SIZE);
  private readonly history = new Int32Array(16 * 128);
  private killers = new Int32Array(256);
  private nodes = 0;
  private deadline = 0;

  /**
   * Picks a move for the side to play.
   *
   * @param moves UCI moves since `startFen`, replayed so repetition is seen.
   */
  choose(startFen: string, moves: string[], level: Level, random: () => number = Math.random): SearchResult | null {
    const pos = new Position(startFen);
    for (const uci of moves) {
      const move = pos.legalMoves().find((m) => moveToUci(m) === uci);
      if (!move) throw new Error(`Illegal move in history: ${uci}`);
      pos.make(move);
    }
    const legal = pos.legalMoves();
    if (!legal.length) return null;
    const { depth, timeMs, noise, blunder } = LEVELS[level];
    if (random() < blunder) {
      return { move: moveToUci(legal[Math.floor(random() * legal.length)]), score: 0, depth: 0 };
    }
    return noise ? this.chooseNoisy(pos, legal, depth, noise, random) : this.search(pos, legal, depth, timeMs);
  }

  /** Scores every root move exactly at a fixed depth, then blurs the scores. */
  private chooseNoisy(pos: Position, legal: Move[], depth: number, noise: number, random: () => number): SearchResult {
    this.begin(Infinity);
    let best: SearchResult | null = null;
    for (const m of legal) {
      pos.make(m);
      const exact = -this.negamax(pos, depth - 1, -INF, INF, 1, true);
      pos.unmake();
      // Never blur a forced mate away: missing it looks broken rather than weak.
      const score = Math.abs(exact) > MATE - 100 ? exact : exact + Math.round((random() * 2 - 1) * noise);
      if (!best || score > best.score) best = { move: moveToUci(m), score, depth };
    }
    return best as SearchResult;
  }

  /** Full-strength search until `maxDepth` or `timeMs`, whichever comes first. */
  search(pos: Position, legal: Move[], maxDepth: number, timeMs: number): SearchResult {
    this.begin(performance.now() + timeMs);
    let best: SearchResult = { move: moveToUci(legal[0]), score: 0, depth: 0 };
    const started = performance.now();
    let order = legal.slice();
    try {
      for (let depth = 1; depth <= maxDepth; depth++) {
        let alpha = -INF;
        let bestMove = order[0];
        for (const m of order) {
          pos.make(m);
          let score: number;
          try {
            if (alpha === -INF) score = -this.negamax(pos, depth - 1, -INF, INF, 1, true);
            else {
              score = -this.negamax(pos, depth - 1, -alpha - 1, -alpha, 1, true);
              if (score > alpha) score = -this.negamax(pos, depth - 1, -INF, -alpha, 1, true);
            }
          } finally {
            pos.unmake();
          }
          if (score > alpha) {
            alpha = score;
            bestMove = m;
            best = { move: moveToUci(m), score, depth };
          }
        }
        order = [bestMove, ...order.filter((m) => m !== bestMove)];
        const outOfTime = performance.now() - started > timeMs * 0.55;
        if (legal.length === 1 || Math.abs(alpha) > MATE - 100 || outOfTime) break;
      }
    } catch (error) {
      if (!(error instanceof TimeUp)) throw error;
    }
    return best;
  }

  private begin(deadline: number): void {
    this.deadline = deadline;
    this.nodes = 0;
    this.killers.fill(0);
    this.history.fill(0);
  }

  private tick(): void {
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) throw new TimeUp();
  }

  private negamax(pos: Position, depth: number, alphaIn: number, beta: number, ply: number, allowNull: boolean): number {
    this.tick();
    if (pos.half >= 100 || pos.repetitions() > 0) return 0;
    const checked = pos.inCheck();
    if (checked && ply < 40) depth++;
    if (depth <= 0) return this.quiesce(pos, alphaIn, beta);

    let alpha = alphaIn;
    const slot = pos.lo & (TT_SIZE - 1);
    let ttMove = 0;
    if (this.ttKey[slot] === pos.hi && this.ttInfo[slot]) {
      ttMove = this.ttMove[slot];
      const bound = this.ttInfo[slot] & 3;
      const score = this.ttScore[slot];
      const usable = this.ttInfo[slot] >> 2 >= depth && Math.abs(score) < MATE - 200;
      if (usable && beta - alpha === 1) {
        if (bound === EXACT || (bound === LOWER && score >= beta) || (bound === UPPER && score <= alpha)) return score;
      }
    }

    if (allowNull && !checked && depth >= 3 && beta - alpha === 1 && Math.abs(beta) < MATE - 200 && pos.hasPieces()) {
      if (pos.evaluate() >= beta) {
        pos.makeNull();
        let score: number;
        try {
          score = -this.negamax(pos, depth - 3 - (depth > 6 ? 1 : 0), -beta, -beta + 1, ply + 1, false);
        } finally {
          pos.unmake();
        }
        if (score >= beta) return beta;
      }
    }

    const moves = this.order(pos, pos.generate(), ttMove, ply);
    let best = -INF;
    let bestMove = 0;
    let played = 0;
    for (const m of moves) {
      const quiet = !moveCaptured(m) && !movePromo(m);
      if (!pos.make(m)) continue;
      played++;
      let score: number;
      try {
        if (played === 1) score = -this.negamax(pos, depth - 1, -beta, -alpha, ply + 1, true);
        else {
          const reduce = quiet && !checked && depth >= 3 && played > 4 ? (played > 12 ? 2 : 1) : 0;
          score = -this.negamax(pos, depth - 1 - reduce, -alpha - 1, -alpha, ply + 1, true);
          if (score > alpha && (reduce || score < beta)) {
            score = -this.negamax(pos, depth - 1, -beta, -alpha, ply + 1, true);
          }
        }
      } finally {
        pos.unmake();
      }
      if (score > best) {
        best = score;
        bestMove = m;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (quiet) {
          const k = Math.min(ply, 127) * 2;
          if (this.killers[k] !== m) {
            this.killers[k + 1] = this.killers[k];
            this.killers[k] = m;
          }
          this.history[pos.board[moveFrom(m)] * 128 + moveTo(m)] += depth * depth;
        }
        break;
      }
    }
    if (!played) return checked ? -MATE + ply : 0;

    this.ttKey[slot] = pos.hi;
    this.ttMove[slot] = bestMove;
    this.ttScore[slot] = best;
    this.ttInfo[slot] = (Math.max(depth, 0) << 2) | (best >= beta ? LOWER : best > alphaIn ? EXACT : UPPER);
    return best;
  }

  /** Follows captures until the position is quiet, so trades are not cut short. */
  private quiesce(pos: Position, alphaIn: number, beta: number): number {
    this.tick();
    const stand = pos.evaluate();
    if (stand >= beta) return stand;
    let alpha = Math.max(alphaIn, stand);
    let best = stand;
    for (const m of this.order(pos, pos.generate(true), 0, 0)) {
      const gain = PIECE_VALUE[moveCaptured(m)] + (movePromo(m) ? PIECE_VALUE[QUEEN] : 0);
      if (stand + gain + 150 < alpha) continue;
      if (!pos.make(m)) continue;
      let score: number;
      try {
        score = -this.quiesce(pos, -beta, -alpha);
      } finally {
        pos.unmake();
      }
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  /** Sorts moves best-guess first: table move, good captures, killers, history. */
  private order(pos: Position, moves: Move[], ttMove: Move, ply: number): Move[] {
    const k = Math.min(ply, 127) * 2;
    const keyed = moves.map((m) => {
      let key: number;
      const captured = moveCaptured(m);
      const mover = pos.board[moveFrom(m)];
      if (m === ttMove) key = 2e9;
      else if (captured || movePromo(m)) {
        const attacker = (mover & 7) === KING ? 1000 : PIECE_VALUE[mover & 7];
        key = 1e9 + PIECE_VALUE[captured] * 16 - attacker + PIECE_VALUE[movePromo(m)] * 16;
      } else if (m === this.killers[k]) key = 9e8;
      else if (m === this.killers[k + 1]) key = 8e8;
      else key = Math.min(this.history[mover * 128 + moveTo(m)], 7e8);
      return { m, key };
    });
    keyed.sort((x, y) => y.key - x.key);
    return keyed.map((entry) => entry.m);
  }
}
