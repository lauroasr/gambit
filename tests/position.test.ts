import { describe, expect, it } from 'vitest';
import { Position, squareIndex } from '../src/ai/position';
import { START_FEN } from '../src/game/match';

/** Counts leaf positions, the standard check of a move generator. */
function perft(pos: Position, depth: number): number {
  if (!depth) return 1;
  let nodes = 0;
  for (const m of pos.generate()) {
    if (!pos.make(m)) continue;
    nodes += perft(pos, depth - 1);
    pos.unmake();
  }
  return nodes;
}

describe('move generator', () => {
  // Published counts from the Chess Programming Wiki.
  it.each([
    ['start', START_FEN, 4, 197281],
    ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['endgame', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
    ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
    ['castling traps', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ])('matches the known count for %s', (_name, fen, depth, nodes) => {
    expect(perft(new Position(fen), depth)).toBe(nodes);
  });

  it('restores hash and score after unmake', () => {
    const pos = new Position('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    const before = [pos.lo, pos.hi, pos.evaluate()];
    perft(pos, 2);
    expect([pos.lo, pos.hi, pos.evaluate()]).toEqual(before);
  });

  it('lets the king take when the other attacker is pinned', () => {
    // The e7 bishop is pinned by the e1 rook, so only the king can take on d8.
    const pos = new Position('3Rk3/4b3/8/8/8/8/8/4R1K1 b - - 0 1');
    expect(pos.exchange(squareIndex('d8'))).toBe(500);
  });

  it('values exchanges on a square', () => {
    // Pawn takes a defended knight: wins 320, loses the pawn.
    const pos = new Position('4k3/2p5/3n4/4P3/8/8/8/4K3 w - - 0 1');
    expect(pos.exchange(squareIndex('d6'))).toBe(220);
  });
});
