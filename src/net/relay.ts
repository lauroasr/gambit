import type { MqttClient } from 'mqtt';

/** Public MQTT brokers. Every message goes through all of them, so any one is enough. */
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const KEEP_SECONDS = 3 * 24 * 3600;

export interface RelayMessage {
  topic: string;
  payload: Uint8Array;
  /** Stored earlier by the broker rather than sent just now. */
  retained: boolean;
}

/** Redundant publish/subscribe over WebSockets. Works behind any phone network. */
export class Relay {
  onMessage: (message: RelayMessage) => void = () => undefined;
  onStatus: (connected: boolean) => void = () => undefined;
  private clients: MqttClient[] = [];
  private closed = false;

  async connect(filter: string, brokers: readonly string[] = BROKERS): Promise<void> {
    const { default: mqtt } = await import('mqtt');
    if (this.closed) return;
    this.clients = brokers.map((url) => {
      const client = mqtt.connect(url, {
        protocolVersion: 5,
        clean: true,
        keepalive: 20,
        reconnectPeriod: 2500,
        connectTimeout: 10_000,
        queueQoSZero: false,
      });
      client.on('connect', () => {
        client.subscribe(filter, { qos: 1 });
        this.onStatus(true);
      });
      client.on('message', (topic, payload, packet) => this.onMessage({ topic, payload, retained: packet.retain }));
      client.on('close', () => this.onStatus(this.connected));
      // Failures surface through `close`; the client keeps retrying by itself.
      client.on('error', () => undefined);
      return client;
    });
  }

  get connected(): boolean {
    return this.clients.some((client) => client.connected);
  }

  /** Sends now and leaves the message on the broker for a peer who arrives later. */
  publish(topic: string, payload: Uint8Array): void {
    for (const client of this.clients) {
      if (!client.connected) continue;
      client.publish(topic, payload as Buffer, {
        qos: 0,
        retain: true,
        properties: { messageExpiryInterval: KEEP_SECONDS },
      });
    }
  }

  /** Reconnects at once instead of waiting for a stale socket to time out. */
  refresh(): void {
    for (const client of this.clients) if (!client.connected) client.reconnect();
  }

  close(): void {
    this.closed = true;
    for (const client of this.clients) client.end(true);
    this.clients = [];
  }
}
