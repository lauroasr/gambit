import {
  BoxGeometry,
  type BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { hat, stick } from './enchanted';
import { type Flyer, paint, ramp, sheetPoints, swell, within } from './flyer';
import { join, taper } from './shapes';
import type { Wisps } from './wisps';

const LOOK = { skin: 0x9dbb6a, dress: 0x34235e, felt: 0x2a1c4e, ribbon: 0xe0902f, hair: 0xd9632a, wood: 0x8a5a2e, straw: 0xd9ae5c, boot: 0x1d1628, cat: 0x15121c };
/** Seconds from one act to the next. */
const ACT_EVERY = 11;
const ACT_OFFSET = 4;
const ACTS = ['spell', 'loop', 'cackle'] as const;
type Act = (typeof ACTS)[number];
const LOOP_RADIUS = 0.95;

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const tube = (points: Vector3[], radius: (t: number) => number, segments = 12, sides = 9): BufferGeometry =>
  taper(new CatmullRomCurve3(points), radius, segments, sides);

/** A witch on her broomstick, with her cat. Every few seconds she casts a spell, flies a loop or cackles. */
export class Witch implements Flyer {
  readonly body = new Group();
  readonly radius = 9.4;
  readonly height = 2.0;
  readonly speed = -0.31;
  /** Everything she flies with. It leaves the circle during a loop. */
  private readonly rig = new Group();
  private readonly torso = new Group();
  private readonly head = new Group();
  private readonly arm = new Group();
  private readonly lantern = new Group();
  private readonly catTail = new Group();
  private readonly cape = new PlaneGeometry(1, 1, 8, 12);
  private readonly locks: Group[] = [];
  private readonly wand = new Object3D();
  private readonly brush = new Object3D();
  private readonly at = new Vector3();
  private owed = 0;
  private readonly cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: DoubleSide });

  constructor() {
    this.rig.scale.setScalar(1.3);
    this.body.add(this.rig);
    this.rig.add(this.solid(this.broom()), this.solid(this.seat()), this.torso, this.lantern, this.cat());
    this.torso.position.set(-0.04, 0.2, 0);
    this.buildTorso();
    this.buildHead();
    this.buildLantern();
    this.brush.position.set(-0.95, 0, 0);
    this.rig.add(this.brush);
    this.pose(0);
  }

  private solid(parts: BufferGeometry[]): Mesh {
    return new Mesh(join(parts), this.cloth);
  }

  private broom(): BufferGeometry[] {
    const parts = [
      paint(tube([v(-0.6, 0, 0), v(-0.1, -0.015, 0), v(0.4, 0.02, 0), v(0.92, 0.08, 0)], (t) => 0.025 - 0.007 * t, 20, 8), LOOK.wood),
      paint(tube([v(-0.5, 0, 0), v(-0.62, 0, 0), v(-0.86, 0, 0)], (t) => 0.035 + 0.06 * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.6), 8, 10), 0xa87c38),
      ...[-0.53, -0.58].map((x) => paint(tube([v(x, 0, 0), v(x - 0.022, 0, 0)], () => 0.052, 2, 12), LOOK.ribbon)),
    ];
    // Loose twigs, a little different in length and direction.
    for (let i = 0; i < 26; i++) {
      const angle = i * 2.39996;
      const wide = 0.045 + 0.085 * Math.sqrt((i % 13) / 13);
      const [y, z] = [Math.cos(angle), Math.sin(angle)];
      const reach = -0.92 - 0.13 * ((i * 7) % 5) * 0.2;
      parts.push(
        paint(tube([v(-0.55, y * 0.03, z * 0.03), v(-0.72, y * wide, z * wide), v(reach, y * wide * 0.8, z * wide * 0.8)], (t) => 0.011 * (1 - t) + 0.003, 5, 4), i % 3 ? LOOK.straw : 0xb98a3c),
      );
    }
    return parts;
  }

  /** The skirt, and the legs that hang on both sides of the broom. */
  private seat(): BufferGeometry[] {
    const parts = [
      paint(tube([v(-0.03, 0.26, 0), v(-0.07, 0.14, 0), v(-0.2, 0.04, 0), v(-0.46, 0.0, 0)], (t) => 0.082 + 0.1 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62), 16, 16), LOOK.dress),
    ];
    const stripes = (at: Vector3): number => (Math.floor((at.x - at.y) * 17) % 2 ? 0xe8dcc4 : 0x5a2f8f);
    for (const side of [-1, 1]) {
      parts.push(
        paint(tube([v(-0.1, 0.04, side * 0.09), v(0.06, -0.06, side * 0.13), v(-0.06, -0.24, side * 0.12), v(-0.24, -0.34, side * 0.1)], (t) => 0.058 - 0.026 * t, 26, 9), stripes),
        // Pointed boots with a cuff.
        paint(tube([v(-0.21, -0.31, side * 0.1), v(-0.3, -0.38, side * 0.1), v(-0.22, -0.44, side * 0.1), v(-0.06, -0.42, side * 0.1), v(-0.03, -0.38, side * 0.1)], (t) => 0.045 * (1 - t * 0.85), 14, 9), LOOK.boot),
      );
    }
    return parts;
  }

  private buildTorso(): void {
    const chest = [
      paint(tube([v(0, 0, 0), v(0.05, 0.13, 0), v(0.12, 0.27, 0), v(0.16, 0.36, 0)], (t) => 0.078 + 0.036 * Math.sin(t * Math.PI) - 0.035 * t, 14, 14), LOOK.dress),
      paint(tube([v(-0.004, 0.02, 0), v(0.008, 0.05, 0)], () => 0.09, 2, 16), LOOK.ribbon),
      paint(tube([v(0.15, 0.33, 0), v(0.19, 0.42, 0)], () => 0.034, 3, 9), LOOK.skin),
      // This arm holds the broom.
      paint(tube([v(0.1, 0.29, -0.09), v(0.22, 0.12, -0.15), v(0.4, -0.08, -0.06)], (t) => 0.04 + 0.018 * Math.sin(t * Math.PI), 12, 9), LOOK.dress),
      paint(new SphereGeometry(0.034, 10, 8).translate(0.41, -0.095, -0.055), LOOK.skin),
    ];
    this.torso.add(this.solid(chest));
    // The other arm turns at the shoulder and carries the wand.
    this.arm.position.set(0.11, 0.29, 0.09);
    this.arm.add(
      this.solid([
        paint(tube([v(0, 0, 0), v(0.13, -0.05, 0.05), v(0.27, 0, 0.03)], (t) => 0.038 + 0.026 * t, 12, 9), LOOK.dress),
        paint(new SphereGeometry(0.033, 10, 8).translate(0.31, 0.01, 0.025), LOOK.skin),
        paint(stick(v(0.27, 0.0, 0.03), v(0.55, 0.09, 0.01), 0.011, 0.006), LOOK.wood),
      ]),
    );
    this.wand.position.set(0.56, 0.095, 0.01);
    this.arm.add(this.wand);
    this.torso.add(this.arm, new Mesh(paint(this.cape, (at) => (Math.abs(at.x) > 0.44 || at.y < -0.45 ? LOOK.ribbon : 0x4b2f8c)), this.cloth));
  }

  private buildHead(): void {
    const { felt, ribbon } = hat(0.21, 0.36, -0.15, 0.075);
    const face = [
      new SphereGeometry(0.088, 18, 14).scale(0.96, 1.12, 0.88),
      // A hooked nose and a pointed chin.
      tube([v(0.07, 0.02, 0), v(0.125, 0.012, 0), v(0.15, -0.022, 0)], (t) => 0.021 * (1 - t) + 0.005, 8, 8),
      new SphereGeometry(0.009, 8, 6).translate(0.118, 0.027, 0.012),
      tube([v(0.045, -0.07, 0), v(0.08, -0.105, 0), v(0.105, -0.108, 0)], (t) => 0.03 * (1 - t) + 0.006, 6, 8),
      ...[-1, 1].map((side) => new ConeGeometry(0.022, 0.08, 8).rotateX(side * 1.25).translate(-0.005, 0.005, side * 0.1)),
    ].map((part) => paint(part, LOOK.skin));
    const features = [-1, 1].flatMap((side) => [
      paint(new SphereGeometry(0.0165, 10, 8).translate(0.074, 0.028, side * 0.034), 0xfff6d0),
      paint(new SphereGeometry(0.0085, 8, 6).translate(0.0885, 0.027, side * 0.035), 0x1a0f14),
      paint(new BoxGeometry(0.012, 0.009, 0.042).rotateX(side * 0.4).translate(0.083, 0.055, side * 0.036), LOOK.hair),
    ]);
    this.head.add(
      this.solid([
        ...face,
        ...features,
        paint(new BoxGeometry(0.01, 0.008, 0.046).translate(0.079, -0.046, 0), 0x5a1622),
        ...felt.map((part) => paint(part, LOOK.felt)),
        paint(ribbon, LOOK.ribbon),
        paint(new BoxGeometry(0.012, 0.045, 0.05).translate(0.121, 0.11, 0), 0xffd45a),
      ]),
    );
    for (let i = 0; i < 7; i++) {
      const z = (i - 3) / 3;
      const lock = new Group();
      const length = 0.34 - Math.abs(z) * 0.07 + (i % 2) * 0.05;
      lock.add(
        this.solid([
          paint(tube([v(0, 0, 0), v(-length * 0.4, -0.06, z * 0.03), v(-length * 0.75, -0.05, z * 0.06), v(-length, -0.1, z * 0.07)], (t) => 0.004 + 0.034 * Math.sin(Math.min(1, 0.3 + t * 0.72) * Math.PI), 12, 7), i % 2 ? LOOK.hair : 0xb84a1c),
        ]),
      );
      lock.position.set(-0.045 + Math.abs(z) * 0.035, 0.03, z * 0.078);
      this.locks.push(lock);
      this.head.add(lock);
    }
    this.head.position.set(0.2, 0.47, 0);
    this.torso.add(this.head);
  }

  private buildLantern(): void {
    this.lantern.position.set(0.84, 0.05, 0);
    const iron = [
      stick(v(0, 0, 0), v(0, -0.11, 0), 0.005),
      new ConeGeometry(0.055, 0.05, 8).translate(0, -0.13, 0),
      new ConeGeometry(0.05, 0.022, 8).translate(0, -0.245, 0),
      ...[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2;
        return stick(v(Math.cos(a) * 0.04, -0.15, Math.sin(a) * 0.04), v(Math.cos(a) * 0.04, -0.24, Math.sin(a) * 0.04), 0.005);
      }),
    ].map((part) => paint(part, LOOK.boot));
    const flame = new Mesh(new SphereGeometry(0.031, 12, 8).scale(1, 1.25, 1).translate(0, -0.195, 0), new MeshBasicMaterial({ color: 0xffd27a, toneMapped: false }));
    this.lantern.add(this.solid(iron), flame);
  }

  /** A black cat that rides on the brush. */
  private cat(): Group {
    const cat = new Group();
    const fur = [
      new SphereGeometry(0.075, 14, 10).scale(0.95, 1.2, 0.8).translate(0, 0.08, 0),
      new SphereGeometry(0.055, 14, 10).translate(0.045, 0.19, 0),
      ...[-1, 1].flatMap((side) => [
        new ConeGeometry(0.02, 0.05, 6).translate(0.045, 0.245, side * 0.03),
        stick(v(0.05, 0.08, side * 0.03), v(0.075, -0.005, side * 0.03), 0.017),
      ]),
    ].map((part) => paint(part, LOOK.cat));
    const eyes = [-1, 1].map((side) => new SphereGeometry(0.0115, 8, 6).translate(0.093, 0.2, side * 0.022));
    this.catTail.position.set(-0.06, 0.04, 0);
    this.catTail.add(this.solid([paint(tube([v(0, 0, 0), v(-0.09, 0.04, 0), v(-0.1, 0.15, 0), v(-0.15, 0.2, 0)], (t) => 0.017 - 0.006 * t, 12, 7), LOOK.cat)]));
    cat.add(this.solid(fur), new Mesh(join(eyes), new MeshBasicMaterial({ color: 0xb6ff5a, toneMapped: false })), this.catTail);
    cat.position.set(-0.62, 0.075, 0);
    return cat;
  }

  /** What she is doing, and for how many seconds. */
  private act(time: number): { act: Act; at: number } {
    const count = Math.floor((time + ACT_OFFSET) / ACT_EVERY);
    return { act: ACTS[within(count, ACTS.length)], at: within(time + ACT_OFFSET, ACT_EVERY) };
  }

  pose(time: number): void {
    const { act, at } = this.act(time);
    const spell = act === 'spell' ? swell(at, 0, 0.6, 2.4, 3.1) : 0;
    const cackle = act === 'cackle' ? swell(at, 0, 0.5, 2.5, 3.2) : 0;
    const turn = act === 'loop' ? ramp(at, 0.2, 2.6) * Math.PI * 2 : 0;
    const crouch = act === 'loop' ? swell(at, 0, 0.3, 2.3, 2.9) : 0;
    this.rig.position.set(Math.sin(turn) * LOOP_RADIUS, (1 - Math.cos(turn)) * LOOP_RADIUS, 0);
    this.rig.rotation.set(Math.sin(time * 0.9) * 0.08, 0, turn + Math.sin(time * 1.4) * 0.05 + cackle * 0.12);

    const laugh = Math.sin(time * 21) * cackle;
    this.torso.rotation.z = -0.12 - crouch * 0.35 + spell * 0.16 + cackle * 0.34 + laugh * 0.025 + Math.sin(time * 1.9) * 0.02;
    this.head.rotation.set(0, Math.sin(time * 0.6) * 0.22 * (1 - spell) + spell * 0.3, 0.1 + crouch * 0.2 + spell * 0.12 + cackle * 0.4 + laugh * 0.07);
    // At rest the hand lies on the broom. For a spell it draws circles in the air.
    this.arm.rotation.set(
      spell * Math.sin(time * 6.5) * 0.45,
      -0.08 + spell * Math.cos(time * 6.5) * 0.35,
      -0.78 + spell * 1.75 + cackle * (1.5 + Math.sin(time * 9) * 0.25),
    );
    this.locks.forEach((lock, i) => {
      lock.rotation.z = -0.1 + Math.sin(time * 5.5 + i * 1.3) * 0.13;
      lock.rotation.y = Math.sin(time * 4.1 + i * 0.9) * 0.1;
    });
    this.lantern.rotation.set(Math.sin(time * 2.1) * 0.22, 0, Math.sin(time * 2.6) * 0.18 - turn);
    this.catTail.rotation.x = Math.sin(time * 2.4) * 0.5;
    this.billow(time);
  }

  /** Lets the cape stream behind her in waves that grow towards the hem. */
  private billow(time: number): void {
    sheetPoints(8, 12, (u, t, out) => {
      const across = u * 2 - 1;
      const wide = 0.1 + 0.2 * t;
      const wave = Math.sin(t * 6.5 - time * 7.5 + across * 1.1) * 0.055 * t;
      out.set(0.1 - Math.abs(across) * 0.02 - t * 0.72, 0.33 - Math.abs(across) * 0.05 * (1 - t) - t * 0.26 + wave + 0.05 * Math.sin(t * Math.PI), across * wide + wave * 0.35);
    }, this.cape.attributes.position);
    this.cape.attributes.position.needsUpdate = true;
    this.cape.computeVertexNormals();
  }

  breathe(time: number, dt: number, wisps: Wisps): void {
    const { act, at } = this.act(time);
    this.body.updateWorldMatrix(true, true);
    const spell = act === 'spell' && at > 0.4 && at < 2.6;
    const looping = act === 'loop' && at > 0.2 && at < 2.8;
    const stray = (wide: number): Vector3 => v(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(wide);
    // Stardust falls from the brush all the time, and more of it in a loop.
    this.owed += dt * (looping ? 60 : 14);
    for (; this.owed >= 1; this.owed--) {
      this.brush.getWorldPosition(this.at);
      wisps.emit('stardust', this.at.add(stray(0.2)), stray(0.35).setY(-0.15 - Math.random() * 0.2), 0.7 + Math.random() * 0.9, 0.15, 0.04);
    }
    if (!spell) return;
    this.wand.getWorldPosition(this.at);
    for (let i = 0; i < 2; i++) wisps.emit('spell', this.at, stray(1.1), 0.6 + Math.random() * 0.6, 0.3, 0.07);
  }
}
