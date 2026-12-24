import type { Color } from 'chess.js';
import { storage } from '../storage';
import { type RoomState, createState, merge, myColor, parseSnapshot, reseat, startRematch, toSnapshot } from './protocol';
import { Relay } from './relay';
import { type RoomKeys, createSecret, deriveKeys, open, seal } from './secret';

const HEARTBEAT_MS = 4000;
const AWAY_AFTER_MS = 13_000;
const FAILING_AFTER_MS = 8000;
const SLEPT_AFTER_MS = 10_000;
const VACANT_AFTER_MS = 20_000;
const CATCH_UP_MS = 5000;
const storageKey = (secret: string): string => `gambit.room.${secret}`;

export interface Presence {
  /** This device reaches at least one relay. */
  connected: boolean;
  /** Not connected for long enough that the player should be told. */
  failing: boolean;
  /** The other player was heard from in the last few seconds. */
  peerOnline: boolean;
}

/** An online game shared by link. Owns the state, its storage and its sync. */
export class Room {
  onState: (state: RoomState) => void = () => undefined;
  onPresence: (presence: Presence) => void = () => undefined;
  /** Someone without a seat is here while the seated guest is away. Host only. */
  onVisitor: (id: string) => void = () => undefined;

  readonly secret: string;
  state: RoomState;
  presence: Presence = { connected: false, failing: false, peerOnline: false };
  private readonly relay = new Relay();
  private keys: RoomKeys | null = null;
  private lastHeard = 0;
  private lastConnected = Date.now();
  private hiddenAt = 0;
  /** When messages could last have started flowing, so silence before it means nothing. */
  private listeningSince = Infinity;
  /** Until when a peer may restore moves this device lost. Never, for a new game. */
  private catchUpUntil: number;
  private timer = 0;
  private closed = false;

  private constructor(secret: string, state: RoomState, reopened: boolean) {
    this.secret = secret;
    this.state = state;
    this.catchUpUntil = reopened ? Infinity : 0;
  }

  static create(hostColor: Color): Room {
    return new Room(createSecret(), createState(crypto.randomUUID(), 'host', hostColor), false);
  }

  /** Opens an invite. Returns to the same seat if this device already has one. */
  static join(secret: string): Room {
    const fresh = createState(crypto.randomUUID(), 'guest', 'w');
    const saved = storage.get(storageKey(secret));
    if (!saved) return new Room(secret, fresh, false);
    return new Room(secret, { ...fresh, ...(JSON.parse(saved) as RoomState) }, true);
  }

  get link(): string {
    return `${location.origin}${location.pathname}#join=${this.secret}`;
  }

  get color(): Color | null {
    return myColor(this.state);
  }

  async start(): Promise<void> {
    this.save();
    this.lastConnected = Date.now();
    document.addEventListener('visibilitychange', this.onVisibility);
    addEventListener('online', this.onOnline);
    addEventListener('storage', this.onStorage);
    this.timer = window.setInterval(() => {
      void this.publish();
      this.updatePresence(this.relay.connected);
    }, HEARTBEAT_MS);
    this.keys = await deriveKeys(this.secret);
    if (this.closed) return;
    this.relay.onStatus = (connected) => {
      if (!connected) this.listeningSince = Infinity;
      else if (this.listeningSince === Infinity) this.listeningSince = Date.now();
      this.updatePresence(connected);
      if (connected) void this.publish();
    };
    this.relay.onMessage = ({ topic, payload, retained }) => void this.receive(topic, payload, retained);
    const { topic } = this.keys;
    await this.relay.connect(this.state.role === 'host' ? `${topic}/g/+` : `${topic}/h`);
  }

  /** Records a move already accepted by the rules. */
  move(uci: string): void {
    this.commit({ ...this.state, moves: [...this.state.moves, uci] });
  }

  /** Gives up, unless the other player already did. */
  resign(): void {
    if (this.color && !this.state.resigned) this.commit({ ...this.state, resigned: this.color });
  }

  requestRematch(): void {
    if (this.color) this.commit(startRematch({ ...this.state, rematch: true }));
  }

  /** Lets a visitor take over from a guest who left. Host only. */
  seat(visitor: string): void {
    this.lastHeard = Date.now();
    this.commit(reseat(this.state, visitor));
  }

  /** Withdraws the invite, so a friend who opens the link later is told. */
  async cancel(): Promise<void> {
    this.state = { ...this.state, closed: true };
    storage.remove(storageKey(this.secret));
    await this.publish();
    this.close(true);
  }

  /** Stops syncing. The seat and the game stay stored. */
  close(flush = false): void {
    this.closed = true;
    window.clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVisibility);
    removeEventListener('online', this.onOnline);
    removeEventListener('storage', this.onStorage);
    this.relay.close(flush);
  }

  private readonly onVisibility = (): void => {
    if (document.hidden) {
      this.hiddenAt = Date.now();
      return;
    }
    if (Date.now() - this.hiddenAt > SLEPT_AFTER_MS) this.relay.restart();
    else void this.publish();
  };

  private readonly onOnline = (): void => this.relay.restart();

  /** Follows moves made in another tab that holds the same seat. */
  private readonly onStorage = (event: StorageEvent): void => {
    if (event.key !== storageKey(this.secret) || !event.newValue) return;
    const theirs = JSON.parse(event.newValue) as RoomState;
    const { game, moves, resigned } = this.state;
    const newer = theirs.game > game || (theirs.game === game && theirs.moves.length > moves.length);
    if (!newer && !(theirs.game === game && theirs.resigned && !resigned)) return;
    this.state = theirs;
    this.onState(theirs);
  };

  private commit(state: RoomState): void {
    this.state = state;
    this.save();
    void this.publish();
    this.onState(state);
  }

  private save(): void {
    storage.set(storageKey(this.secret), JSON.stringify(this.state));
  }

  private async publish(): Promise<void> {
    if (!this.keys || this.closed) return;
    const topic = `${this.keys.topic}/${this.state.role === 'host' ? 'h' : `g/${this.state.id}`}`;
    this.relay.publish(topic, await seal(this.keys.key, topic, toSnapshot(this.state)));
  }

  private async receive(topic: string, payload: Uint8Array, retained: boolean): Promise<void> {
    if (!this.keys) return;
    const snap = parseSnapshot(await open(this.keys.key, topic, payload));
    if (!snap || this.closed || snap.from === this.state.id) return;
    const isPeer = this.state.role !== 'host' || this.state.guest === null || this.state.guest === snap.from;
    if (!isPeer) {
      const silence = Date.now() - Math.max(this.lastHeard, this.listeningSince);
      if (!retained && silence > VACANT_AFTER_MS) this.onVisitor(snap.from);
      return;
    }
    if (!retained) {
      this.lastHeard = Date.now();
      this.updatePresence(this.relay.connected);
    }
    const next = merge(this.state, snap, Date.now() < this.catchUpUntil);
    if (this.catchUpUntil === Infinity) this.catchUpUntil = Date.now() + CATCH_UP_MS;
    if (next !== this.state) this.commit(next);
  }

  private updatePresence(connected: boolean): void {
    const now = Date.now();
    if (connected) this.lastConnected = now;
    const next: Presence = {
      connected,
      failing: !connected && now - this.lastConnected >= FAILING_AFTER_MS,
      peerOnline: connected && now - this.lastHeard < AWAY_AFTER_MS,
    };
    const { presence } = this;
    const same = (Object.keys(next) as (keyof Presence)[]).every((key) => next[key] === presence[key]);
    if (same) return;
    this.presence = next;
    this.onPresence(next);
  }
}
