import type { Color } from 'chess.js';
import { type RoomState, createState, merge, myColor, parseSnapshot, startRematch, toSnapshot } from './protocol';
import { Relay } from './relay';
import { type RoomKeys, createSecret, deriveKeys, open, seal } from './secret';

const HEARTBEAT_MS = 4000;
const AWAY_AFTER_MS = 13_000;
const storageKey = (secret: string): string => `gambit.room.${secret}`;

export interface Presence {
  /** This device reaches at least one relay. */
  connected: boolean;
  /** The other player was heard from in the last few seconds. */
  peerOnline: boolean;
}

/** An online game shared by link. Owns the state, its storage and its sync. */
export class Room {
  onState: (state: RoomState) => void = () => undefined;
  onPresence: (presence: Presence) => void = () => undefined;

  readonly secret: string;
  state: RoomState;
  presence: Presence = { connected: false, peerOnline: false };
  private readonly relay = new Relay();
  private keys: RoomKeys | null = null;
  private lastHeard = 0;
  private timer = 0;
  private closed = false;

  private constructor(secret: string, state: RoomState) {
    this.secret = secret;
    this.state = state;
  }

  static create(hostColor: Color): Room {
    return new Room(createSecret(), createState(crypto.randomUUID(), 'host', hostColor));
  }

  /** Opens an invite. Returns to the same seat if this device already has one. */
  static join(secret: string): Room {
    const saved = localStorage.getItem(storageKey(secret));
    const state = saved ? (JSON.parse(saved) as RoomState) : createState(crypto.randomUUID(), 'guest', 'w');
    return new Room(secret, state);
  }

  get link(): string {
    return `${location.origin}${location.pathname}#join=${this.secret}`;
  }

  get color(): Color | null {
    return myColor(this.state);
  }

  async start(): Promise<void> {
    this.save();
    this.keys = await deriveKeys(this.secret);
    if (this.closed) return;
    this.relay.onStatus = (connected) => {
      this.updatePresence(connected);
      if (connected) void this.publish();
    };
    this.relay.onMessage = ({ topic, payload, retained }) => void this.receive(topic, payload, retained);
    const { topic } = this.keys;
    document.addEventListener('visibilitychange', this.onVisible);
    this.timer = window.setInterval(() => {
      void this.publish();
      this.updatePresence(this.relay.connected);
    }, HEARTBEAT_MS);
    await this.relay.connect(this.state.role === 'host' ? `${topic}/g/+` : `${topic}/h`);
  }

  /** Records a move already accepted by the rules. */
  move(uci: string): void {
    this.commit({ ...this.state, moves: [...this.state.moves, uci] });
  }

  resign(): void {
    if (this.color) this.commit({ ...this.state, resigned: this.color });
  }

  requestRematch(): void {
    this.commit(startRematch({ ...this.state, rematch: true }));
  }

  close(): void {
    this.closed = true;
    window.clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.relay.close();
  }

  private readonly onVisible = (): void => {
    if (document.hidden) return;
    this.relay.refresh();
    void this.publish();
  };

  private commit(state: RoomState): void {
    this.state = state;
    this.save();
    void this.publish();
    this.onState(state);
  }

  private save(): void {
    localStorage.setItem(storageKey(this.secret), JSON.stringify(this.state));
  }

  private async publish(): Promise<void> {
    // Watchers have nothing to say.
    if (!this.keys || this.closed || this.state.role === 'watcher') return;
    const topic = `${this.keys.topic}/${this.state.role === 'host' ? 'h' : `g/${this.state.id}`}`;
    this.relay.publish(topic, await seal(this.keys.key, topic, toSnapshot(this.state)));
  }

  private async receive(topic: string, payload: Uint8Array, retained: boolean): Promise<void> {
    if (!this.keys) return;
    const snap = parseSnapshot(await open(this.keys.key, topic, payload));
    if (!snap || this.closed || snap.from === this.state.id) return;
    const isPeer = this.state.role !== 'host' || this.state.guest === null || this.state.guest === snap.from;
    if (isPeer && !retained) {
      this.lastHeard = Date.now();
      this.updatePresence(this.relay.connected);
    }
    const next = merge(this.state, snap);
    if (next !== this.state) this.commit(next);
  }

  private updatePresence(connected: boolean): void {
    const peerOnline = connected && Date.now() - this.lastHeard < AWAY_AFTER_MS;
    if (connected === this.presence.connected && peerOnline === this.presence.peerOnline) return;
    this.presence = { connected, peerOnline };
    this.onPresence(this.presence);
  }
}
