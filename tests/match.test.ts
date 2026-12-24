import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../src/i18n';
import { Match } from '../src/game/match';

afterEach(() => setLang('en'));

describe('Match', () => {
  it('lists targets for a piece', () => {
    const match = new Match();
    expect(match.targets('e2').map((t) => t.to).sort()).toEqual(['e3', 'e4']);
    expect(match.targets('b1').every((t) => t.kind === 'move' && !t.risky)).toBe(true);
  });

  it('flags captures and squares that lose material', () => {
    const match = Match.from(['e2e4', 'd7d5']);
    expect(match.targets('e4').find((t) => t.to === 'd5')?.kind).toBe('capture');
    expect(match.targets('d1').find((t) => t.to === 'h5')?.risky).toBe(false);
    expect(match.targets('d1').find((t) => t.to === 'g4')?.risky).toBe(true);
  });

  it('explains blocked, pinned and in-check pieces', () => {
    expect(new Match().explain('a1').detail).toMatch(/^Blocked/);
    expect(new Match().explain('e1').detail).toMatch(/^Blocked/);
    // 1.e4 e5 2.d4 Bb4+ : the b1 knight may block, the a1 rook cannot help.
    const check = Match.from(['e2e4', 'e7e5', 'd2d4', 'f8b4']);
    expect(check.explain('a1').detail).toMatch(/in check/);
    const pinned = Match.from(['e2e4', 'e7e5', 'd2d4', 'f8b4', 'b1c3', 'g8f6']);
    expect(pinned.explain('c3').detail).toMatch(/^Pinned/);
  });

  it('reports en passant with the captured pawn on its own square', () => {
    const match = Match.from(['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    const played = match.play('e5d6');
    expect(played.captured).toEqual({ type: 'p', square: 'd5' });
  });

  it('reports the rook when castling', () => {
    const match = Match.from(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5']);
    expect(match.targets('e1').find((t) => t.to === 'g1')?.kind).toBe('castle');
    expect(match.play('e1g1').rook).toEqual({ from: 'h1', to: 'f1' });
  });

  it('ends on checkmate, and refuses further moves', () => {
    const match = Match.from(['f2f3', 'e7e5', 'g2g4']);
    expect(match.describe('d8h4')).toBe('Queen to h4 is checkmate.');
    match.play('d8h4');
    expect(match.outcome()).toEqual({ kind: 'won', winner: 'b', reason: 'checkmate' });
    expect(() => match.play('a2a3')).toThrow();
  });

  it('draws on threefold repetition', () => {
    const loop = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    expect(Match.from([...loop, ...loop]).outcome()).toEqual({ kind: 'draw', reason: 'repetition' });
  });

  it('undoes moves and rejects illegal ones', () => {
    const match = Match.from(['e2e4']);
    expect(() => match.play('e7e4')).toThrow();
    match.undo();
    expect(match.turn).toBe('w');
    expect(match.moves).toEqual([]);
  });

  it('explains in Brazilian Portuguese, with the right gender', () => {
    setLang('pt');
    expect(new Match().explain('b1')).toEqual({ title: 'Cavalo', detail: 'Pula em L, por cima de qualquer peça.' });
    expect(Match.from(['f2f3', 'e7e5', 'g2g4']).describe('d8h4')).toBe('Dama em h4 é xeque-mate.');
    expect(Match.from(['e2e4', 'd7d5', 'e4d5']).describe('d8d5')).toBe('Dama em d5 captura o peão.');
    expect(Match.from(['g2g3', 'b7b6', 'f1g2', 'g8f6']).describe('g2a8')).toBe('Bispo em a8 captura a torre.');
  });
});
