import { type Level, type SearchResult, Searcher } from './search';

export interface ThinkRequest {
  id: number;
  startFen: string;
  moves: string[];
  level: Level;
}

export interface ThinkReply {
  id: number;
  result: SearchResult | null;
}

const searcher = new Searcher();

self.onmessage = (event: MessageEvent<ThinkRequest>): void => {
  const { id, startFen, moves, level } = event.data;
  const reply: ThinkReply = { id, result: searcher.choose(startFen, moves, level) };
  self.postMessage(reply);
};
