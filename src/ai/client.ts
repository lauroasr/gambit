import { START_FEN } from '../game/match';
import type { Level, SearchResult } from './search';
import type { ThinkReply, ThinkRequest } from './worker';

/** Runs the AI off the main thread so animation never stutters while it thinks. */
export class AiClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending: { id: number; resolve: (result: SearchResult | null) => void } | null = null;

  /** Resolves with null if the game is over or a newer request replaced this one. */
  think(moves: string[], level: Level): Promise<SearchResult | null> {
    this.cancel();
    const worker = (this.worker ??= this.spawn());
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending = { id, resolve };
      const request: ThinkRequest = { id, startFen: START_FEN, moves: [...moves], level };
      worker.postMessage(request);
    });
  }

  /** Drops the current search. Its promise resolves with null. */
  cancel(): void {
    this.pending?.resolve(null);
    this.pending = null;
  }

  private spawn(): Worker {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<ThinkReply>): void => {
      if (this.pending?.id !== event.data.id) return;
      const { resolve } = this.pending;
      this.pending = null;
      resolve(event.data.result);
    };
    return worker;
  }
}
