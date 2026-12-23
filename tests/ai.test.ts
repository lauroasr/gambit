import { describe, expect, it } from 'vitest';
import { Position } from '../src/ai/position';
import { type Level, Searcher } from '../src/ai/search';
import { Match, START_FEN } from '../src/game/match';

describe('AI', () => {
  it('finds mate in two at full strength', () => {
    const pos = new Position('r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 0');
    const result = new Searcher().search(pos, pos.legalMoves(), 6, 5000);
    expect(result.move).toBe('d5f6');
  });

  it.each<Level>(['easy', 'medium', 'hard'])('%s takes a mate in one', (level) => {
    // random() of 0.5 avoids the blunder roll and adds no noise.
    const result = new Searcher().choose(START_FEN, ['f2f3', 'e7e5', 'g2g4'], level, () => 0.5);
    expect(result?.move).toBe('d8h4');
  });

  it('returns null when there is nothing to play', () => {
    expect(new Searcher().choose(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4'], 'hard')).toBeNull();
  });

  it('only ever returns legal moves', () => {
    const searcher = new Searcher();
    for (let game = 0; game < 3; game++) {
      const match = new Match();
      for (let ply = 0; ply < 120 && match.outcome().kind === 'playing'; ply++) {
        const result = searcher.choose(START_FEN, match.moves, 'easy');
        expect(result).not.toBeNull();
        if (result) match.play(result.move);
      }
    }
  });
});
