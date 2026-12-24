import { storage } from '../storage';

/** Synthesised sounds, so there is nothing to download. */
export class Sound {
  enabled = storage.get('gambit.sound') !== 'off';
  private context: AudioContext | null = null;

  /** Browsers only allow audio after a touch; call this from one. */
  unlock(): void {
    this.context ??= new AudioContext();
    // Not just 'suspended': iPhones report 'interrupted' after a call or a lock.
    if (this.context.state !== 'running') void this.context.resume();
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    storage.set('gambit.sound', this.enabled ? 'on' : 'off');
    return this.enabled;
  }

  /** A short filtered noise burst: the grain of stone on stone. */
  private knock(frequency: number, volume: number, length: number, delay = 0): void {
    const ctx = this.context;
    if (!ctx || !this.enabled) return;
    const at = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 6;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency, Q: 1.4 });
    const gain = new GainNode(ctx, { gain: volume });
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(at);
  }

  private tone(frequency: number, volume: number, length: number, delay = 0, type: OscillatorType = 'sine'): void {
    const ctx = this.context;
    if (!ctx || !this.enabled) return;
    const at = ctx.currentTime + delay;
    const osc = new OscillatorNode(ctx, { frequency, type });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length);
  }

  select(): void {
    this.knock(2600, 0.25, 0.05);
  }

  move(): void {
    this.knock(1300, 0.9, 0.11);
    this.tone(150, 0.3, 0.12);
  }

  capture(): void {
    this.knock(800, 1.3, 0.2);
    this.tone(95, 0.5, 0.24);
    for (let i = 0; i < 5; i++) this.knock(2200 + Math.random() * 2200, 0.25, 0.06, 0.08 + Math.random() * 0.35);
  }

  check(): void {
    this.tone(659, 0.12, 0.5, 0, 'triangle');
    this.tone(880, 0.12, 0.7, 0.12, 'triangle');
  }

  end(won: boolean): void {
    const notes = won ? [392, 523, 659, 784, 1047] : [392, 349, 311, 262];
    notes.forEach((note, i) => this.tone(note, 0.14, 0.9, i * 0.13, 'triangle'));
  }
}
