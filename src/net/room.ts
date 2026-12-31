import type { Color } from 'chess.js';
import { storage } from '../storage';
import type { Rules } from '../game/clock';
import type { Style } from '../scene/style';
import {
  type RoomState,
  addMove,
  createState,
  deliver,
  merge,
  myColor,
  parseSnapshot,
  reseat,
  restoreState,
  startRematch,
  stop,
  toSnapshot,
} from './protocol';
import { Relay } from './relay';
import { type RoomKeys, createSecret, deriveKeys, open, seal } from './secret';

const HEARTBEAT_MS = 4000;
const AWAY_AFTER_MS = 13_000;
const FAILING_AFTER_MS = 8000;
const SLEPT_AFTER_MS = 10_000;
const VACANT_AFTER_MS = 20_000;
/** How long to wait for a friend who is gone, or whose move may be on its way, before claiming a win on time. */
export const CLAIM_AFTER_MS = 10_000;
const storageKey = (secret: string): string => `gambit.room.${secret}`;
/** Where `caughtUpAt` is kept. Apart from the state, which another tab may have moved on. */
const caughtUpKey = (secret: string): string => `${storageKey(secret)}.caughtUpAt`;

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
  /** When this device last looked around. A long gap means it slept, or its timers were held back. */
  private lookedAt = Date.now();
  private awakeSince = Date.now();
  /** Any move the friend made before this would have reached us by then. */
  private caughtUpAt: number;
  private timer = 0;
  private closed = false;

  private constructor(secret: string, state: RoomState) {
    this.secret = secret;
    this.state = state;
    this.caughtUpAt = Number(storage.get(caughtUpKey(secret)) ?? 0);
  }

  static create(hostColor: Color, rules: Rules, style: Style): Room {
    const state = createState(crypto.randomUUID(), 'host', hostColor, rules, Date.now(), style);
    return new Room(createSecret(), state);
  }

  /** Opens an invite. Returns to the same seat if this device already has one. */
  static join(secret: string): Room {
    const fresh = createState(crypto.randomUUID(), 'guest', 'w');
    const saved = storage.get(storageKey(secret));
    if (!saved) return new Room(secret, fresh);
    return new Room(secret, restoreState(fresh, JSON.parse(saved) as Partial<RoomState>));
  }

  /** Notes a look picked in the menu for a game this device joined. A host's look is read when the game opens. */
  static rememberStyle(secret: string, style: Style): void {
    const saved = storage.get(storageKey(secret));
    if (!saved) return;
    const state = JSON.parse(saved) as Partial<RoomState>;
    if (state.role !== 'host') storage.set(storageKey(secret), JSON.stringify({ ...state, ownStyle: style }));
  }

  get link(): string {
    return `${location.origin}${location.pathname}#join=${this.secret}`;
  }

  get color(): Color | null {
    return myColor(this.state);
  }

  /** True once connected for long enough to have heard of any move the friend made. */
  get upToDate(): boolean {
    return this.relay.connected && Date.now() - this.listeningSince > CLAIM_AFTER_MS;
  }

  async start(): Promise<void> {
    this.save();
    this.lastConnected = Date.now();
    document.addEventListener('visibilitychange', this.onVisibility);
    addEventListener('online', this.onOnline);
    addEventListener('storage', this.onStorage);
    this.timer = window.setInterval(() => {
      this.look();
      void this.publish();
      this.updatePresence(this.relay.connected);
    }, HEARTBEAT_MS);
    this.keys = await deriveKeys(this.secret);
    if (this.closed) return;
    this.relay.onStatus = (connected) => {
      if (!connected) this.listeningSince = Infinity;
      else if (this.listeningSince === Infinity) this.listeningSince = Date.now();
      this.updatePresence(connected);
      if (!connected) return;
      if (this.state.unsent) this.commit(deliver(this.state));
      else void this.publish();
    };
    this.relay.onMessage = ({ topic, payload, retained }) => void this.receive(topic, payload, retained);
    const { topic } = this.keys;
    await this.relay.connect(this.state.role === 'host' ? `${topic}/g/+` : `${topic}/h`);
  }

  /** Records a move already accepted by the rules. */
  move(uci: string): void {
    this.commit(addMove(this.state, uci, Date.now(), !this.keys || !this.relay.connected));
  }

  /** Gives up, unless the other player already did. */
  resign(): void {
    if (this.color && !this.state.resigned) this.commit(stop(this.state, 'resigned', this.color));
  }

  /** Records that a side's time is up: our own, or the friend's while they are gone. */
  expire(color: Color): void {
    if (this.color && !this.state.expired) this.commit(stop(this.state, 'expired', color));
  }

  /** Turns the danger tips on or off for both players. Host only. */
  setTips(tips: boolean): void {
    if (this.state.role === 'host') this.commit({ ...this.state, tips });
  }

  /** Changes the look: for the guests too if we host the game, or else only here. */
  setStyle(style: Style): void {
    const { role, ownStyle } = this.state;
    if (role === 'host' ? style === this.state.style : style === ownStyle) return;
    this.commit({ ...this.state, ...(role === 'host' ? { style } : { ownStyle: style }) });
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
    storage.remove(caughtUpKey(this.secret));
    await this.publish();
    this.close(true);
  }

  /** Stops syncing. The seat and the game stay stored. */
  close(flush = false): void {
    if (!this.state.closed) this.keepCaughtUpAt();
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
      // A reload or a closed tab hides the page first.
      this.keepCaughtUpAt();
      return;
    }
    if (Date.now() - this.hiddenAt > SLEPT_AFTER_MS) this.relay.restart();
    else void this.publish();
  };

  private readonly onOnline = (): void => this.relay.restart();

  /** Follows moves made in another tab that holds the same seat. */
  private readonly onStorage = (event: StorageEvent): void => {
    if (event.key !== storageKey(this.secret) || !event.newValue) return;
    const theirs = restoreState(this.state, JSON.parse(event.newValue) as Partial<RoomState>);
    const { game, moves, resigned, expired } = this.state;
    const newer = theirs.game > game || (theirs.game === game && theirs.moves.length > moves.length);
    const ended = theirs.game === game && ((theirs.resigned && !resigned) || (theirs.expired && !expired));
    if (!newer && !ended) {
      // Rules may change without a move, and so may the wish for a rematch. Both tabs publish, so they have to agree.
      const { tips, limit, turnLimit, style, ownStyle, rematch } = theirs;
      const shared = { tips, limit, turnLimit, style, ownStyle, rematch };
      const same = (Object.keys(shared) as (keyof typeof shared)[]).every((key) => shared[key] === this.state[key]);
      if (theirs.game !== game || same) return;
      this.state = { ...this.state, ...shared };
      this.onState(this.state);
      return;
    }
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
    this.look();
    const next = merge(this.state, snap, Date.now(), this.caughtUpAt);
    if (next !== this.state) this.commit(next);
  }

  /**
   * Moves `caughtUpAt` on while this device is awake and connected. After a gap
   * only the time before it is certain: a sleeping phone looks connected until
   * it finds out otherwise.
   */
  private look(): void {
    const now = Date.now();
    const gap = now - this.lookedAt > SLEPT_AFTER_MS;
    if (this.upToDate && now - this.awakeSince > CLAIM_AFTER_MS) this.caughtUpAt = gap ? this.lookedAt : now;
    if (gap) this.awakeSince = now;
    this.lookedAt = now;
  }

  private keepCaughtUpAt(): void {
    this.look();
    storage.set(caughtUpKey(this.secret), String(this.caughtUpAt));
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
