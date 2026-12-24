import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { PIECE_VALUE, Position, moveToUci, squareIndex } from '../ai/position';
import { type DrawReason, type MoveReason, t } from '../i18n';

export type { Color, PieceSymbol, Square };

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const VALUE_INDEX: Record<PieceSymbol, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };

export interface Target {
  to: Square;
  kind: 'move' | 'capture' | 'castle';
  promotes: boolean;
  /** The opponent could win material by taking the piece on this square. */
  risky: boolean;
}

export interface Played {
  uci: string;
  san: string;
  from: Square;
  to: Square;
  color: Color;
  piece: PieceSymbol;
  promotion?: PieceSymbol;
  captured?: { type: PieceSymbol; square: Square };
  /** The rook's part of castling. */
  rook?: { from: Square; to: Square };
}

/** A square beside the king that it may not enter, and a piece that guards it. */
export interface Guarded {
  square: Square;
  by: { type: PieceSymbol; square: Square };
}

export type Outcome =
  | { kind: 'playing'; check: boolean }
  | { kind: 'won'; winner: Color; reason: 'checkmate' | 'resignation' | 'time' }
  | { kind: 'draw'; reason: DrawReason };

export const other = (color: Color): Color => (color === 'w' ? 'b' : 'w');

/** Expands a chess.js move with the squares the 3D board has to animate. */
function toPlayed(move: Move): Played {
  const played: Played = {
    uci: move.from + move.to + (move.promotion ?? ''),
    san: move.san,
    from: move.from,
    to: move.to,
    color: move.color,
    piece: move.piece,
    promotion: move.promotion,
  };
  if (move.captured) {
    const square = move.isEnPassant() ? ((move.to[0] + move.from[1]) as Square) : move.to;
    played.captured = { type: move.captured, square };
  }
  const rank = move.from[1];
  if (move.isKingsideCastle()) played.rook = { from: `h${rank}` as Square, to: `f${rank}` as Square };
  if (move.isQueensideCastle()) played.rook = { from: `a${rank}` as Square, to: `d${rank}` as Square };
  return played;
}

/** One game: the rules, its history, and plain-language explanations. */
export class Match {
  private readonly chess = new Chess();
  private readonly played: Played[] = [];
  private resigned: Color | null = null;
  private expired: Color | null = null;
  /** The outcome of the position on the board, until something changes it. */
  private known: Outcome | null = null;

  /** Rebuilds a game from stored moves. Throws if any of them is illegal. */
  static from(moves: readonly string[]): Match {
    const match = new Match();
    for (const uci of moves) match.play(uci);
    return match;
  }

  get turn(): Color {
    return this.chess.turn();
  }

  get moves(): string[] {
    return this.played.map((p) => p.uci);
  }

  get history(): readonly Played[] {
    return this.played;
  }

  get last(): Played | undefined {
    return this.played.at(-1);
  }

  pieceAt(square: Square): { type: PieceSymbol; color: Color } | undefined {
    return this.chess.get(square);
  }

  pieces(): { type: PieceSymbol; color: Color; square: Square }[] {
    return this.chess.board().flatMap((row) => row.filter((cell) => cell !== null));
  }

  /** Plays a UCI move such as `e2e4` or `e7e8q`. Throws if it is illegal. */
  play(uci: string): Played {
    if (this.outcome().kind !== 'playing') throw new Error('The game is over');
    const move = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const played = toPlayed(move);
    this.known = null;
    this.played.push(played);
    return played;
  }

  undo(): Played | undefined {
    this.resigned = this.expired = this.known = null;
    this.chess.undo();
    return this.played.pop();
  }

  resign(color: Color): void {
    this.resigned = color;
    this.known = null;
  }

  /** Ends the game because a side used up its time. */
  expire(color: Color): void {
    this.expired = color;
    this.known = null;
  }

  outcome(): Outcome {
    return (this.known ??= this.judge());
  }

  private judge(): Outcome {
    if (this.chess.isCheckmate()) return { kind: 'won', winner: other(this.turn), reason: 'checkmate' };
    if (this.resigned) return { kind: 'won', winner: other(this.resigned), reason: 'resignation' };
    if (this.expired) {
      const winner = other(this.expired);
      const bare = this.pieces().every((piece) => piece.color !== winner || piece.type === 'k');
      return bare ? { kind: 'draw', reason: 'time' } : { kind: 'won', winner, reason: 'time' };
    }
    if (this.chess.isStalemate()) return { kind: 'draw', reason: 'stalemate' };
    if (this.chess.isInsufficientMaterial()) return { kind: 'draw', reason: 'material' };
    if (this.chess.isThreefoldRepetition()) return { kind: 'draw', reason: 'repetition' };
    if (this.chess.isDrawByFiftyMoves()) return { kind: 'draw', reason: 'fifty' };
    return { kind: 'playing', check: this.chess.isCheck() };
  }

  kingSquare(color: Color): Square {
    return this.chess.findPiece({ type: 'k', color })[0];
  }

  /** Every square the piece may legally go to, one entry per square. */
  targets(square: Square): Target[] {
    const byTo = new Map<Square, Target>();
    const position = new Position(this.chess.fen());
    const legal = position.legalMoves();
    for (const move of this.chess.moves({ square, verbose: true })) {
      if (byTo.has(move.to)) continue;
      const castles = move.isKingsideCastle() || move.isQueensideCastle();
      const uci = move.from + move.to + (move.promotion ? 'q' : '');
      const packed = legal.find((m) => moveToUci(m) === uci);
      let risky = false;
      if (packed && move.piece !== 'k') {
        position.make(packed);
        const gained = move.captured ? PIECE_VALUE[VALUE_INDEX[move.captured]] : 0;
        risky = position.exchange(squareIndex(move.to)) > gained + 20;
        position.unmake();
      }
      byTo.set(move.to, {
        to: move.to,
        kind: castles ? 'castle' : move.captured ? 'capture' : 'move',
        promotes: Boolean(move.promotion),
        risky,
      });
    }
    return [...byTo.values()];
  }

  /**
   * Squares the king could step to if they were not attacked. The king itself
   * is lifted off first, because it cannot hide behind the square it leaves.
   */
  guarded(square: Square): Guarded[] {
    const king = this.pieceAt(square);
    if (king?.type !== 'k' || king.color !== this.turn) return [];
    const board = new Chess(this.chess.fen());
    board.remove(square);
    const file = square.charCodeAt(0);
    const rank = Number(square[1]);
    const found: Guarded[] = [];
    for (const [df, dr] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]) {
      const to = (String.fromCharCode(file + df) + String(rank + dr)) as Square;
      if (!/^[a-h][1-8]$/.test(to) || this.pieceAt(to)?.color === king.color) continue;
      const by = board.attackers(to, other(king.color)).at(0);
      const type = by && this.pieceAt(by)?.type;
      if (by && type) found.push({ square: to, by: { type, square: by } });
    }
    return found;
  }

  /** Says what a selected piece can do, or why it cannot move. */
  explain(square: Square): { title: string; detail: string } {
    const piece = this.pieceAt(square);
    if (!piece) return { title: '', detail: '' };
    const { howItMoves, stuck, piece: names } = t();
    const title = names[piece.type];
    if (this.targets(square).length) return { title, detail: howItMoves[piece.type] };
    const check = this.chess.isCheck();
    if (check) return { title, detail: piece.type === 'k' ? stuck.kingInCheck : stuck.inCheck };
    if (this.wouldExposeKing(square)) return { title, detail: piece.type === 'k' ? stuck.kingBoxed : stuck.pinned };
    return { title, detail: `${stuck.blocked} ${howItMoves[piece.type]}` };
  }

  /** True when the piece has somewhere to go but every move exposes its king. */
  private wouldExposeKing(square: Square): boolean {
    const from = squareIndex(square);
    return new Position(this.chess.fen()).generate().some((m) => (m & 127) === from);
  }

  /** Describes a legal move in a sentence, for hints. */
  describe(uci: string): string {
    const trial = Match.from(this.moves);
    const before = new Position(this.chess.fen());
    const from = uci.slice(0, 2) as Square;
    const played = trial.play(uci);
    const result = trial.outcome();
    if (result.kind === 'won') return t().mateHint(played.piece, played.to);
    if (played.rook) return t().castleHint;
    const reasons: MoveReason[] = [];
    if (played.promotion) reasons.push({ kind: 'promotes', piece: played.promotion });
    if (played.captured) reasons.push({ kind: 'takes', piece: played.captured.type });
    if (result.kind === 'playing' && result.check) reasons.push({ kind: 'check' });
    if (!reasons.length) {
      before.makeNull();
      const inDanger = before.exchange(squareIndex(from)) > 0;
      const central = 'de'.includes(played.to[0]) && '45'.includes(played.to[1]);
      const fromHome = 'nb'.includes(played.piece) && from[1] === (played.color === 'w' ? '1' : '8');
      reasons.push({ kind: inDanger ? 'escapes' : central ? 'centre' : fromHome ? 'develops' : 'improves' });
    }
    return t().moveHint(played.piece, played.to, reasons);
  }

  /** Pieces each side has taken, in the order they fell. */
  captures(): Record<Color, PieceSymbol[]> {
    const taken: Record<Color, PieceSymbol[]> = { w: [], b: [] };
    for (const p of this.played) if (p.captured) taken[p.color].push(p.captured.type);
    return taken;
  }
}

/** True if the moves form a legal game from the start. */
export function isPlayable(moves: readonly string[]): boolean {
  try {
    Match.from(moves);
    return true;
  } catch {
    return false;
  }
}
