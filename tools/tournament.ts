/** Plays AI levels against each other: `npm run tournament -- easy medium 10 [hardMs]`. */
import { LEVELS, type Level, Searcher } from '../src/ai/search';
import { Match, START_FEN } from '../src/game/match';

const [a, b, games, hardMs] = process.argv.slice(2);
LEVELS.hard.timeMs = Number(hardMs ?? 150);
let scoreA = 0;
let depth = 0;
let count = 0;
for (let g = 0; g < Number(games); g++) {
  const match = new Match();
  const searchers = [new Searcher(), new Searcher()];
  const levels = (g % 2 ? [b, a] : [a, b]) as Level[];
  while (match.outcome().kind === 'playing' && match.moves.length < 160) {
    const side = match.moves.length % 2;
    const result = searchers[side].choose(START_FEN, match.moves, levels[side]);
    if (!result) break;
    if (levels[side] === 'hard') {
      depth += result.depth;
      count++;
    }
    match.play(result.move);
  }
  const outcome = match.outcome();
  if (outcome.kind === 'won') scoreA += (outcome.winner === 'w') === (g % 2 === 0) ? 1 : 0;
  else scoreA += 0.5;
}
console.log(`${a} ${scoreA} - ${Number(games) - scoreA} ${b}` + (count ? `, hard mean depth ${(depth / count).toFixed(1)}` : ''));
