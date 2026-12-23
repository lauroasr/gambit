/**
 * An invite link holds one random secret in its #fragment, which browsers never
 * send to a server. The relay channel and the encryption key both derive from
 * it, so relays see neither the moves nor who can join.
 */

export interface RoomKeys {
  topic: string;
  key: CryptoKey;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

export const createSecret = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
export const isSecret = (value: string): boolean => /^[A-Za-z0-9_-]{22}$/.test(value);

export async function deriveKeys(secret: string): Promise<RoomKeys> {
  const digest = (label: string): Promise<ArrayBuffer> =>
    crypto.subtle.digest('SHA-256', encoder.encode(`gambit/${label}/${secret}`));
  const topic = toBase64Url(new Uint8Array(await digest('topic'))).slice(0, 24);
  const key = await crypto.subtle.importKey('raw', await digest('key'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { topic: `gambit3d/${topic}`, key };
}

/** Encrypts JSON, bound to its topic so it cannot be replayed on another. */
export async function seal(key: CryptoKey, topic: string, value: unknown): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(JSON.stringify(value));
  const algorithm = { name: 'AES-GCM', iv, additionalData: encoder.encode(topic) };
  const sealed = new Uint8Array(await crypto.subtle.encrypt(algorithm, key, data));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return out;
}

/** Decrypts a message. Returns null if it was not sealed with this key and topic. */
export async function open(key: CryptoKey, topic: string, message: Uint8Array): Promise<unknown> {
  try {
    const bytes = new Uint8Array(message);
    const algorithm = { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(topic) };
    return JSON.parse(decoder.decode(await crypto.subtle.decrypt(algorithm, key, bytes.slice(12))));
  } catch {
    return null;
  }
}
