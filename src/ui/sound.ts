import type { Style } from '../scene/style';
import { storage } from '../storage';

/** Safari's switch for how a page's audio behaves. Other browsers lack it. */
interface AudioSessionNavigator {
  audioSession?: { type: 'auto' | 'playback' };
}

/** Notes of a soft pentatonic scale, so any two sounds agree with each other. */
const NOTE = { c4: 262, e4: 330, g4: 392, a4: 440, c5: 523, d5: 587, e5: 659, g5: 784, a5: 880, c6: 1047, e6: 1319, g6: 1568 };

/** A context that has not started this long after a touch never will. */
const STUCK_AFTER_MS = 1200;

/** Synthesised sounds, so there is nothing to download. */
export class Sound {
  enabled = storage.get('gambit.sound') !== 'off';
  /** Witchcraft adds bells and whispers to the same events. */
  style: Style = 'classic';
  private context: AudioContext | null = null;
  private output: AudioNode | null = null;
  /** When a context that is still silent was first asked to start. */
  private askedAt: number | null = null;

  /**
   * Browsers only allow audio after a touch; call this from one. iPhones also
   * need the session set to playback, or the silent switch mutes the page, and
   * they can leave a context stuck after a call or a lock, so it is replaced.
   */
  unlock(): void {
    if (!this.enabled) return;
    if (this.context?.state === 'running') {
      this.askedAt = null;
      return;
    }
    const now = performance.now();
    if (this.context && this.askedAt !== null && now - this.askedAt > STUCK_AFTER_MS) {
      void this.context.close().catch(() => undefined);
      this.context = this.askedAt = null;
    }
    this.setSession('playback');
    this.context ??= this.open();
    this.askedAt ??= now;
    void this.context.resume().catch(() => undefined);
    // Older iPhones only wake up once something has been played inside a touch.
    const silence = new AudioBufferSourceNode(this.context, { buffer: this.context.createBuffer(1, 1, 22050) });
    silence.connect(this.context.destination);
    silence.start();
  }

  /** Tries to recover after the page was in the background. */
  wake(): void {
    if (this.enabled && this.context && this.context.state !== 'running') void this.context.resume().catch(() => undefined);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    storage.set('gambit.sound', on ? 'on' : 'off');
    if (on) {
      this.unlock();
      this.turn();
    } else this.setSession('auto');
  }

  private setSession(type: 'auto' | 'playback'): void {
    const { audioSession } = navigator as AudioSessionNavigator;
    if (audioSession) audioSession.type = type;
  }

  /** Everything passes a soft low-pass and a compressor, which keeps it gentle. */
  private open(): AudioContext {
    const context = new AudioContext();
    const master = new GainNode(context, { gain: 0.9 });
    const soften = new BiquadFilterNode(context, { type: 'lowpass', frequency: 5200, Q: 0.3 });
    const level = new DynamicsCompressorNode(context, { threshold: -16, ratio: 5, attack: 0.004, release: 0.2 });
    master.connect(soften).connect(level).connect(context.destination);
    this.output = master;
    return context;
  }

  /** A short filtered noise burst: the grain of wood on stone. */
  private knock(frequency: number, volume: number, length: number, delay = 0): void {
    const { context: ctx, output } = this;
    if (!ctx || !output || !this.enabled) return;
    const at = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 6;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency, Q: 1.4 });
    source.connect(filter).connect(new GainNode(ctx, { gain: volume })).connect(output);
    source.start(at);
  }

  /** A breath of noise that slides from one pitch to another. */
  private whoosh(from: number, to: number, volume: number, length: number, delay = 0): void {
    const { context: ctx, output } = this;
    if (!ctx || !output || !this.enabled) return;
    const at = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / data.length) ** 2;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: from, Q: 1.8 });
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    source.connect(filter).connect(new GainNode(ctx, { gain: volume })).connect(output);
    source.start(at);
  }

  private tone(frequency: number, volume: number, length: number, delay = 0, type: OscillatorType = 'sine'): void {
    const { context: ctx, output } = this;
    if (!ctx || !output || !this.enabled) return;
    const at = ctx.currentTime + delay;
    const osc = new OscillatorNode(ctx, { frequency, type });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(output);
    osc.start(at);
    osc.stop(at + length);
  }

  /** A small bell: a note with two quiet overtones. */
  private bell(frequency: number, volume: number, length: number, delay = 0): void {
    this.tone(frequency, volume, length, delay);
    this.tone(frequency * 2, volume * 0.28, length * 0.6, delay);
    this.tone(frequency * 3.01, volume * 0.1, length * 0.35, delay);
  }

  /** A run of tiny random bells, like falling sparks. */
  private sparkle(count: number, volume: number, delay = 0): void {
    const notes = [NOTE.c6, NOTE.e6, NOTE.g6, NOTE.a5, NOTE.g5];
    for (let i = 0; i < count; i++) {
      this.tone(notes[Math.floor(Math.random() * notes.length)] * 1.5, volume, 0.35, delay + i * 0.045 + Math.random() * 0.03);
    }
  }

  private get magic(): boolean {
    return this.style === 'magic';
  }

  tap(): void {
    this.knock(1900, 0.16, 0.04);
  }

  select(): void {
    if (this.magic) this.bell(NOTE.g5, 0.09, 0.4);
    else {
      this.knock(2100, 0.2, 0.05);
      this.tone(NOTE.g4, 0.06, 0.16);
    }
  }

  /** The piece or the square cannot be used. */
  refuse(): void {
    this.tone(196, 0.13, 0.16, 0, 'triangle');
    this.tone(165, 0.11, 0.2, 0.09, 'triangle');
  }

  move(): void {
    if (this.magic) this.whoosh(500, 1500, 0.35, 0.3);
    this.knock(1050, this.magic ? 0.35 : 0.7, 0.1);
    this.tone(150, 0.26, 0.14);
  }

  /** The rook lands beside the king. */
  castle(): void {
    this.knock(900, 0.6, 0.1);
    this.bell(NOTE.c5, 0.07, 0.5, 0.04);
    this.bell(NOTE.g5, 0.07, 0.6, 0.14);
  }

  /** The moment before a capture in the witchcraft style. */
  spell(dragon: boolean): void {
    if (dragon) this.whoosh(320, 110, 1.5, 0.7);
    else {
      this.whoosh(700, 3400, 0.6, 0.34);
      this.tone(NOTE.e5, 0.07, 0.3, 0, 'triangle');
    }
  }

  capture(): void {
    this.knock(620, 0.9, 0.18);
    this.tone(98, 0.4, 0.26);
    if (this.magic) this.sparkle(9, 0.05, 0.03);
    else for (let i = 0; i < 4; i++) this.knock(1700 + Math.random() * 1500, 0.16, 0.06, 0.08 + Math.random() * 0.3);
  }

  promote(): void {
    [NOTE.c5, NOTE.e5, NOTE.g5, NOTE.c6].forEach((note, i) => this.bell(note, 0.09, 0.7, i * 0.08));
    if (this.magic) this.sparkle(8, 0.04, 0.3);
  }

  undo(): void {
    this.whoosh(1200, 420, 0.3, 0.22);
  }

  hint(): void {
    this.bell(NOTE.d5, 0.08, 0.5);
    this.bell(NOTE.a5, 0.08, 0.7, 0.1);
  }

  /** It is this player's turn. */
  turn(): void {
    this.bell(NOTE.e5, 0.11, 0.6);
    this.bell(NOTE.a5, 0.1, 0.9, 0.13);
  }

  check(): void {
    this.tone(NOTE.e5, 0.1, 0.45, 0, 'triangle');
    this.tone(NOTE.c5, 0.1, 0.45, 0.12, 'triangle');
    this.tone(NOTE.e5, 0.1, 0.6, 0.24, 'triangle');
  }

  /** One of the last seconds on this player's clock. */
  tick(): void {
    this.tone(NOTE.a5, 0.06, 0.09);
  }

  join(): void {
    [NOTE.g4, NOTE.c5, NOTE.e5].forEach((note, i) => this.bell(note, 0.09, 0.7, i * 0.1));
  }

  end(result: 'won' | 'lost' | 'draw'): void {
    const notes = {
      won: [NOTE.g4, NOTE.c5, NOTE.e5, NOTE.g5, NOTE.c6],
      lost: [NOTE.a4, NOTE.g4, NOTE.e4, NOTE.c4],
      draw: [NOTE.e4, NOTE.g4, NOTE.e4],
    }[result];
    notes.forEach((note, i) => this.bell(note, 0.1, 1.1, i * 0.15));
    if (result === 'won') this.sparkle(12, 0.035, 0.7);
  }
}
