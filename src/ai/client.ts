import { START_FEN } from '../game/match';
import type { Level, SearchResult } from './search';
import type { ThinkReply, ThinkRequest } from './worker';

interface Pending {
  request: ThinkRequest;
  retried: boolean;
  resolve: (result: SearchResult | null) => void;
  reject: (error: Error) => void;
}

/** Runs the AI off the main thread so animation never stutters while it thinks. */
export class AiClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending: Pending | null = null;

  /**
   * Resolves with null if the game is over or a newer request replaced this
   * one. Rejects if the AI cannot run, even after a fresh start.
   */
  think(moves: string[], level: Level): Promise<SearchResult | null> {
    this.cancel();
    const request: ThinkRequest = { id: this.nextId++, startFen: START_FEN, moves: [...moves], level };
    return new Promise((resolve, reject) => {
      this.pending = { request, retried: false, resolve, reject };
      this.send(request);
    });
  }

  /** Drops the current search. Its promise resolves with null. */
  cancel(): void {
    this.pending?.resolve(null);
    this.pending = null;
  }

  private send(request: ThinkRequest): void {
    this.worker ??= this.spawn();
    this.worker.postMessage(request);
  }

  private spawn(): Worker {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<ThinkReply>): void => {
      if (this.pending?.request.id !== event.data.id) return;
      const { resolve } = this.pending;
      this.pending = null;
      resolve(event.data.result);
    };
    worker.onerror = (): void => {
      if (this.worker === worker) this.recover();
    };
    return worker;
  }

  /** Replaces a broken worker and asks once more before giving up. */
  private recover(): void {
    this.worker?.terminate();
    this.worker = null;
    const { pending } = this;
    if (!pending) return;
    if (pending.retried) {
      this.pending = null;
      pending.reject(new Error('The AI worker failed twice'));
      return;
    }
    pending.retried = true;
    this.send(pending.request);
  }
}
