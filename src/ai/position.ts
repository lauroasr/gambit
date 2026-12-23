/**
 * Compact 0x88 chess position used by the AI search. The UI uses chess.js as
 * its rules authority; this exists because the search needs far more speed.
 */

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
const BLACK_BIT = 8;

export type Side = 0 | 1;

/** Move packed as from | to<<7 | promotion<<14 | captured<<17 | flag<<20. */
export type Move = number;

const FLAG_EP = 1;
const FLAG_DOUBLE = 2;
const FLAG_CASTLE = 3;

export const moveFrom = (m: Move): number => m & 127;
export const moveTo = (m: Move): number => (m >> 7) & 127;
export const movePromo = (m: Move): number => (m >> 14) & 7;
export const moveCaptured = (m: Move): number => (m >> 17) & 7;
const moveFlag = (m: Move): number => m >> 20;

export const PIECE_VALUE: readonly number[] = [0, 100, 320, 330, 500, 900, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];

const KNIGHT_STEPS = [-33, -31, -18, -14, 14, 18, 31, 33];
const BISHOP_STEPS = [-17, -15, 15, 17];
const ROOK_STEPS = [-16, -1, 1, 16];
const KING_STEPS = [-17, -16, -15, -1, 1, 15, 16, 17];

// Piece-square tables, a8 first, from White's point of view.
const PST_PAWN = [
  0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0,
  0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0,
];
const PST_KNIGHT = [
  -50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15,
  20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];
const PST_BISHOP = [
  -20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10,
  5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10,
  -10, -10, -10, -10, -10, -20,
];
const PST_ROOK = [
  0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0,
  0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0,
];
const PST_QUEEN = [
  -20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0,
  -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10,
  -20,
];
const PST_KING = [
  -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40,
  -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20,
  -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20,
];
const PST_KING_END = [
  -50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30,
  -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0,
  0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50,
];
const PST_MID = [PST_PAWN, PST_PAWN, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, PST_KING];
const PASSED_BONUS = [0, 10, 15, 25, 45, 75, 120, 0];

/** Score tables indexed by [coloured piece * 128 + square], signed for White. */
const MID = new Int16Array(16 * 128);
const END = new Int16Array(16 * 128);
const HASH_LO = new Int32Array(16 * 128);
const HASH_HI = new Int32Array(16 * 128);
const CASTLE_LO = new Int32Array(16);
const CASTLE_HI = new Int32Array(16);
const EP_LO = new Int32Array(128);
const EP_HI = new Int32Array(128);

let seed = 0x2545f491;
/** Deterministic xorshift, so hashes are the same in every worker. */
function random32(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
}
const SIDE_LO = random32();
const SIDE_HI = random32();

for (let type = PAWN; type <= KING; type++) {
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const sq = rank * 16 + file;
      const whiteIdx = (7 - rank) * 8 + file;
      const blackIdx = rank * 8 + file;
      const mid = PST_MID[type];
      const end = type === KING ? PST_KING_END : mid;
      MID[type * 128 + sq] = PIECE_VALUE[type] + mid[whiteIdx];
      END[type * 128 + sq] = PIECE_VALUE[type] + end[whiteIdx];
      MID[(type | BLACK_BIT) * 128 + sq] = -(PIECE_VALUE[type] + mid[blackIdx]);
      END[(type | BLACK_BIT) * 128 + sq] = -(PIECE_VALUE[type] + end[blackIdx]);
    }
  }
}
for (let i = 0; i < HASH_LO.length; i++) {
  HASH_LO[i] = random32();
  HASH_HI[i] = random32();
}
for (let i = 1; i < 16; i++) {
  CASTLE_LO[i] = random32();
  CASTLE_HI[i] = random32();
}
for (let i = 0; i < 128; i++) {
  EP_LO[i] = random32();
  EP_HI[i] = random32();
}

/** Castling rights that survive a move touching a square. */
const CASTLE_KEEP = new Uint8Array(128).fill(15);
CASTLE_KEEP[0x00] = 13;
CASTLE_KEEP[0x07] = 14;
CASTLE_KEEP[0x04] = 12;
CASTLE_KEEP[0x70] = 7;
CASTLE_KEEP[0x77] = 11;
CASTLE_KEEP[0x74] = 3;

const FEN_PIECES = ' pnbrqk';

export const squareName = (sq: number): string => 'abcdefgh'[sq & 15] + String((sq >> 4) + 1);
export const squareIndex = (name: string): number => (Number(name[1]) - 1) * 16 + name.charCodeAt(0) - 97;
export const moveToUci = (m: Move): string =>
  squareName(moveFrom(m)) + squareName(moveTo(m)) + (movePromo(m) ? FEN_PIECES[movePromo(m)] : '');

interface Undo {
  move: Move;
  castling: number;
  ep: number;
  half: number;
  lo: number;
  hi: number;
}

export class Position {
  readonly board = new Int8Array(128);
  side: Side = 0;
  /** Bits: 1 white O-O, 2 white O-O-O, 4 black O-O, 8 black O-O-O. */
  castling = 0;
  ep = -1;
  half = 0;
  lo = 0;
  hi = 0;
  private readonly kings = [0, 0];
  private mid = 0;
  private end = 0;
  private phase = 0;
  private readonly stack: Undo[] = [];

  constructor(fen: string) {
    const [placement, side, castling, ep, half] = fen.split(' ');
    placement.split('/').forEach((row, i) => {
      let file = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') {
          file += Number(ch);
        } else {
          const type = FEN_PIECES.indexOf(ch.toLowerCase());
          this.put(ch === ch.toLowerCase() ? type | BLACK_BIT : type, (7 - i) * 16 + file);
          file++;
        }
      }
    });
    if (side === 'b') {
      this.side = 1;
      this.lo ^= SIDE_LO;
      this.hi ^= SIDE_HI;
    }
    [...'KQkq'].forEach((ch, bit) => {
      if (castling.includes(ch)) this.castling |= 1 << bit;
    });
    this.lo ^= CASTLE_LO[this.castling];
    this.hi ^= CASTLE_HI[this.castling];
    if (ep && ep !== '-') this.setEp(squareIndex(ep));
    this.half = Number(half ?? 0);
  }

  private put(piece: number, sq: number): void {
    const i = piece * 128 + sq;
    this.board[sq] = piece;
    this.lo ^= HASH_LO[i];
    this.hi ^= HASH_HI[i];
    this.mid += MID[i];
    this.end += END[i];
    this.phase += PHASE[piece & 7];
    if ((piece & 7) === KING) this.kings[piece >> 3] = sq;
  }

  private lift(sq: number): number {
    const piece = this.board[sq];
    const i = piece * 128 + sq;
    this.board[sq] = 0;
    this.lo ^= HASH_LO[i];
    this.hi ^= HASH_HI[i];
    this.mid -= MID[i];
    this.end -= END[i];
    this.phase -= PHASE[piece & 7];
    return piece;
  }

  /** Records en passant only when a pawn could use it, so repetitions hash alike. */
  private setEp(sq: number): void {
    const from = sq + (this.side === 0 ? -16 : 16);
    const pawn = this.side === 0 ? PAWN : PAWN | BLACK_BIT;
    const usable =
      (!((from - 1) & 0x88) && this.board[from - 1] === pawn) || (!((from + 1) & 0x88) && this.board[from + 1] === pawn);
    if (!usable) return;
    this.ep = sq;
    this.lo ^= EP_LO[sq];
    this.hi ^= EP_HI[sq];
  }

  attacked(sq: number, by: Side): boolean {
    const b = this.board;
    const bit = by << 3;
    const pawnDir = by === 0 ? -16 : 16;
    for (const side of [pawnDir - 1, pawnDir + 1]) {
      if (!((sq + side) & 0x88) && b[sq + side] === (PAWN | bit)) return true;
    }
    for (const step of KNIGHT_STEPS) {
      if (!((sq + step) & 0x88) && b[sq + step] === (KNIGHT | bit)) return true;
    }
    for (const step of KING_STEPS) {
      if (!((sq + step) & 0x88) && b[sq + step] === (KING | bit)) return true;
    }
    for (const step of BISHOP_STEPS) {
      let t = sq + step;
      while (!(t & 0x88) && !b[t]) t += step;
      if (!(t & 0x88) && (b[t] === (BISHOP | bit) || b[t] === (QUEEN | bit))) return true;
    }
    for (const step of ROOK_STEPS) {
      let t = sq + step;
      while (!(t & 0x88) && !b[t]) t += step;
      if (!(t & 0x88) && (b[t] === (ROOK | bit) || b[t] === (QUEEN | bit))) return true;
    }
    return false;
  }

  inCheck(): boolean {
    return this.attacked(this.kings[this.side], (this.side ^ 1) as Side);
  }

  /** Pseudo-legal moves; `make` rejects those that leave the king attacked. */
  generate(capturesOnly = false): Move[] {
    const out: Move[] = [];
    const b = this.board;
    const us = this.side;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const piece = b[sq];
      if (!piece || piece >> 3 !== us) continue;
      const type = piece & 7;
      if (type === PAWN) this.pawnMoves(sq, capturesOnly, out);
      else if (type === KNIGHT) this.stepMoves(sq, KNIGHT_STEPS, false, capturesOnly, out);
      else if (type === KING) this.stepMoves(sq, KING_STEPS, false, capturesOnly, out);
      else if (type === BISHOP) this.stepMoves(sq, BISHOP_STEPS, true, capturesOnly, out);
      else if (type === ROOK) this.stepMoves(sq, ROOK_STEPS, true, capturesOnly, out);
      else this.stepMoves(sq, KING_STEPS, true, capturesOnly, out);
    }
    if (!capturesOnly) this.castleMoves(out);
    return out;
  }

  private stepMoves(sq: number, steps: number[], slides: boolean, capturesOnly: boolean, out: Move[]): void {
    const b = this.board;
    for (const step of steps) {
      let t = sq + step;
      while (!(t & 0x88)) {
        const hit = b[t];
        if (hit) {
          if (hit >> 3 !== this.side) out.push(sq | (t << 7) | ((hit & 7) << 17));
          break;
        }
        if (!capturesOnly) out.push(sq | (t << 7));
        if (!slides) break;
        t += step;
      }
    }
  }

  private pawnMoves(sq: number, capturesOnly: boolean, out: Move[]): void {
    const b = this.board;
    const dir = this.side === 0 ? 16 : -16;
    const rank = sq >> 4;
    const promotes = rank === (this.side === 0 ? 6 : 1);
    const push = (to: number, captured: number, flag: number): void => {
      const base = sq | (to << 7) | (captured << 17) | (flag << 20);
      if (promotes) for (let p = QUEEN; p >= KNIGHT; p--) out.push(base | (p << 14));
      else out.push(base);
    };
    const one = sq + dir;
    if (!b[one] && (!capturesOnly || promotes)) {
      push(one, 0, 0);
      const two = one + dir;
      if (!capturesOnly && rank === (this.side === 0 ? 1 : 6) && !b[two]) push(two, 0, FLAG_DOUBLE);
    }
    for (const t of [one - 1, one + 1]) {
      if (t & 0x88) continue;
      if (b[t] && b[t] >> 3 !== this.side) push(t, b[t] & 7, 0);
      else if (t === this.ep) push(t, PAWN, FLAG_EP);
    }
  }

  private castleMoves(out: Move[]): void {
    const b = this.board;
    const home = this.side === 0 ? 0x04 : 0x74;
    const them = (this.side ^ 1) as Side;
    const short = this.side === 0 ? 1 : 4;
    const long = short << 1;
    if (!(this.castling & (short | long)) || this.attacked(home, them)) return;
    if (this.castling & short && !b[home + 1] && !b[home + 2] && !this.attacked(home + 1, them)) {
      out.push(home | ((home + 2) << 7) | (FLAG_CASTLE << 20));
    }
    if (
      this.castling & long &&
      !b[home - 1] &&
      !b[home - 2] &&
      !b[home - 3] &&
      !this.attacked(home - 1, them)
    ) {
      out.push(home | ((home - 2) << 7) | (FLAG_CASTLE << 20));
    }
  }

  /** Plays a pseudo-legal move. Returns false, with the position untouched, if illegal. */
  make(m: Move): boolean {
    this.stack.push({ move: m, castling: this.castling, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi });
    const from = moveFrom(m);
    const to = moveTo(m);
    const flag = moveFlag(m);
    const us = this.side;
    this.clearEp();
    if (flag === FLAG_EP) this.lift(to + (us === 0 ? -16 : 16));
    else if (moveCaptured(m)) this.lift(to);
    const piece = this.lift(from);
    this.put(movePromo(m) ? movePromo(m) | (us << 3) : piece, to);
    if (flag === FLAG_CASTLE) {
      const short = to > from;
      this.put(this.lift(short ? to + 1 : to - 2), short ? to - 1 : to + 1);
    }
    this.lo ^= CASTLE_LO[this.castling];
    this.hi ^= CASTLE_HI[this.castling];
    this.castling &= CASTLE_KEEP[from] & CASTLE_KEEP[to];
    this.lo ^= CASTLE_LO[this.castling];
    this.hi ^= CASTLE_HI[this.castling];
    this.half = (piece & 7) === PAWN || moveCaptured(m) ? 0 : this.half + 1;
    this.side = (us ^ 1) as Side;
    this.lo ^= SIDE_LO;
    this.hi ^= SIDE_HI;
    if (flag === FLAG_DOUBLE) this.setEp((from + to) >> 1);
    if (this.attacked(this.kings[us], this.side)) {
      this.unmake();
      return false;
    }
    return true;
  }

  private clearEp(): void {
    if (this.ep < 0) return;
    this.lo ^= EP_LO[this.ep];
    this.hi ^= EP_HI[this.ep];
    this.ep = -1;
  }

  unmake(): void {
    const u = this.stack.pop();
    if (!u) return;
    this.side = (this.side ^ 1) as Side;
    const us = this.side;
    if (u.move) {
      const from = moveFrom(u.move);
      const to = moveTo(u.move);
      const flag = moveFlag(u.move);
      const captured = moveCaptured(u.move);
      const piece = this.lift(to);
      this.put(movePromo(u.move) ? PAWN | (us << 3) : piece, from);
      if (flag === FLAG_CASTLE) {
        const short = to > from;
        this.put(this.lift(short ? to - 1 : to + 1), short ? to + 1 : to - 2);
      }
      if (captured) this.put(captured | ((us ^ 1) << 3), flag === FLAG_EP ? to + (us === 0 ? -16 : 16) : to);
    }
    this.castling = u.castling;
    this.ep = u.ep;
    this.half = u.half;
    this.lo = u.lo;
    this.hi = u.hi;
  }

  /** Passes the turn, for null-move pruning. Undo with `unmake`. */
  makeNull(): void {
    this.stack.push({ move: 0, castling: this.castling, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi });
    this.clearEp();
    this.half++;
    this.side = (this.side ^ 1) as Side;
    this.lo ^= SIDE_LO;
    this.hi ^= SIDE_HI;
  }

  /** True when the side to move has more than pawns, so null-move pruning is safe. */
  hasPieces(): boolean {
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) continue;
      const p = this.board[sq];
      if (p && p >> 3 === this.side && (p & 7) !== PAWN && (p & 7) !== KING) return true;
    }
    return false;
  }

  /** Occurrences of the current position among reversible moves played so far. */
  repetitions(): number {
    let count = 0;
    const last = this.stack.length;
    for (let i = last - 2; i >= Math.max(0, last - this.half); i -= 2) {
      if (this.stack[i].lo === this.lo && this.stack[i].hi === this.hi) count++;
    }
    return count;
  }

  legalMoves(): Move[] {
    return this.generate().filter((m) => {
      if (!this.make(m)) return false;
      this.unmake();
      return true;
    });
  }

  /** Static score in centipawns for the side to move. */
  evaluate(): number {
    const b = this.board;
    const files = [new Int8Array(8), new Int8Array(8)];
    const front = [new Int8Array(8).fill(8), new Int8Array(8).fill(8)];
    const back = [new Int8Array(8).fill(-1), new Int8Array(8).fill(-1)];
    const bishops = [0, 0];
    const pawns: number[] = [];
    const rooks: number[] = [];
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const p = b[sq];
      if (!p) continue;
      const color = p >> 3;
      const type = p & 7;
      if (type === PAWN) {
        const f = sq & 7;
        const r = sq >> 4;
        files[color][f]++;
        front[color][f] = Math.min(front[color][f], r);
        back[color][f] = Math.max(back[color][f], r);
        pawns.push(sq);
      } else if (type === BISHOP) bishops[color]++;
      else if (type === ROOK) rooks.push(sq);
    }
    let bonus = 0;
    if (bishops[0] > 1) bonus += 30;
    if (bishops[1] > 1) bonus -= 30;
    let endBonus = 0;
    for (const sq of pawns) {
      const color = b[sq] >> 3;
      const sign = color ? -1 : 1;
      const f = sq & 7;
      const r = sq >> 4;
      const own = files[color];
      if (own[f] > 1) bonus -= 8 * sign;
      if (!(f > 0 && own[f - 1]) && !(f < 7 && own[f + 1])) bonus -= 12 * sign;
      let passed = true;
      for (let g = Math.max(0, f - 1); g <= Math.min(7, f + 1); g++) {
        if (color === 0 ? back[1][g] > r : front[0][g] < r) passed = false;
      }
      if (passed) {
        const gain = PASSED_BONUS[color === 0 ? r : 7 - r];
        bonus += (gain >> 1) * sign;
        endBonus += (gain >> 1) * sign;
      }
    }
    for (const sq of rooks) {
      const color = b[sq] >> 3;
      const f = sq & 7;
      if (!files[color][f]) bonus += (files[color ^ 1][f] ? 10 : 20) * (color ? -1 : 1);
    }
    const phase = Math.min(24, this.phase);
    const score = Math.round((this.mid * phase + (this.end + endBonus) * (24 - phase)) / 24) + bonus;
    return (this.side === 0 ? score : -score) + 10;
  }

  /**
   * Best material the side to move can win by trading on one square, in
   * centipawns. Zero when capturing there does not pay.
   */
  exchange(sq: number): number {
    const target = this.board[sq] & 7;
    if (!target) return 0;
    const attackers = this.generate(true)
      .filter((m) => moveTo(m) === sq && (!movePromo(m) || movePromo(m) === QUEEN))
      .sort((x, y) => PIECE_VALUE[this.board[moveFrom(x)] & 7] - PIECE_VALUE[this.board[moveFrom(y)] & 7]);
    for (const m of attackers) {
      // The king ranks as worthless in PIECE_VALUE; use it only when nothing else can take.
      if ((this.board[moveFrom(m)] & 7) === KING && attackers.length > 1) continue;
      if (!this.make(m)) continue;
      const net = PIECE_VALUE[target] - this.exchange(sq);
      this.unmake();
      return Math.max(0, net);
    }
    return 0;
  }
}
