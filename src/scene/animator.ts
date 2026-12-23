export type Ease = (t: number) => number;

export const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOut: Ease = (t) => 1 - (1 - t) ** 3;
export const easeIn: Ease = (t) => t * t;
export const easeBack: Ease = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
/** Settles with two small bounces, like a weighted piece landing. */
export const easeBounce: Ease = (t) => {
  if (t < 0.6) return (t / 0.6) ** 2;
  if (t < 0.85) return 1 - 0.06 * (1 - ((t - 0.725) / 0.125) ** 2);
  return 1 - 0.015 * (1 - ((t - 0.925) / 0.075) ** 2);
};

interface Tween {
  elapsed: number;
  duration: number;
  delay: number;
  ease: Ease;
  update: (t: number) => void;
  done: () => void;
}

/** Runs promise-based tweens from the render loop. */
export class Animator {
  private tweens: Tween[] = [];

  get busy(): boolean {
    return this.tweens.length > 0;
  }

  /** Calls `update` with eased progress from 0 to 1; resolves when finished. */
  run(duration: number, update: (t: number) => void, ease: Ease = easeInOut, delay = 0): Promise<void> {
    return new Promise((done) => {
      this.tweens.push({ elapsed: 0, duration, delay, ease, update, done });
    });
  }

  step(dt: number): void {
    const current = this.tweens;
    this.tweens = [];
    const alive = current.filter((tween) => {
      tween.elapsed += dt;
      const time = tween.elapsed - tween.delay;
      if (time < 0) return true;
      const t = Math.min(1, time / tween.duration);
      tween.update(tween.ease(t));
      if (t < 1) return true;
      tween.done();
      return false;
    });
    // Tweens started from inside an update were pushed to the fresh list.
    this.tweens = [...alive, ...this.tweens];
  }

  /** Jumps every running tween to its end state. */
  finish(): void {
    const current = this.tweens;
    this.tweens = [];
    for (const tween of current) {
      tween.update(tween.ease(1));
      tween.done();
    }
  }
}
