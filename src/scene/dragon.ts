import {
  Bone,
  type BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Flyer, paint, sheetPoints, swell, within } from './flyer';
import { taper } from './shapes';
import { scales } from './textures';
import type { Wisps } from './wisps';

const HIDE = { back: 0x5e1412, flank: 0x9c2a1a, belly: 0xe0a65c, horn: 0xe9d9b4, claw: 0x2a1a18 };
/** Seconds from one breath of fire to the next. The first comes soon after the table is set. */
const BREATH_EVERY = 16;
const BREATH_OFFSET = 11;

/** Where each bone turns. The tail and the neck are chains that leave from the trunk. */
const TAIL = [-0.5, -0.86, -1.22, -1.58, -1.94].map((x) => new Vector3(x, 0.02, 0));
const NECK = [new Vector3(0.42, 0.08, 0), new Vector3(0.68, 0.2, 0), new Vector3(0.9, 0.36, 0), new Vector3(1.1, 0.48, 0)];
const JAW = new Vector3(1.16, 0.45, 0);
const SHOULDER = new Vector3(0.22, 0.17, 0.13);
/** How far out along the span each part of a wing begins. */
const WING = [0, 0.6, 1.2];

type Weights = (at: Vector3) => [bone: number, weight: number][];

/** The part of the skeleton a point follows when bones lie one after another along an axis. */
function along(value: number, joints: readonly number[], bones: readonly number[]): [number, number][] {
  // `bones[0]` rules before the first joint. Around each joint the two sides mix.
  const soft = 0.12;
  let k = 0;
  while (k < joints.length && value > joints[k] + soft) k++;
  if (k === joints.length || value < joints[k] - soft) return [[bones[k], 1]];
  const mix = (value - joints[k] + soft) / (soft * 2);
  return [[bones[k], 1 - mix], [bones[k + 1], mix]];
}

function skin<T extends BufferGeometry>(geometry: T, weights: Weights): T {
  const { position } = geometry.attributes;
  const index: number[] = [];
  const weight: number[] = [];
  const at = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const [a, b = [0, 0]] = weights(at.fromBufferAttribute(position, i));
    index.push(a[0], b[0], 0, 0);
    weight.push(a[1], b[1], 0, 0);
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  return geometry;
}

/** A dragon with a bending neck and tail and jointed wings. From time to time it breathes fire. */
export class Dragon implements Flyer {
  readonly body = new Group();
  readonly radius = 8.3;
  readonly height = 1.2;
  readonly speed = 0.24;
  private readonly bones: Bone[] = [];
  private readonly trunk = this.bone(new Vector3());
  private readonly tail = this.chain(TAIL);
  private readonly neck = this.chain(NECK);
  private readonly jaw = this.bone(JAW, this.neck[3], NECK[3]);
  private readonly wings = [1, -1].map((side) =>
    this.chain(WING.map((z) => new Vector3(SHOULDER.x, SHOULDER.y, side * (SHOULDER.z + z)))),
  );
  /** Where the fire leaves the mouth, and a point ahead of it. */
  private readonly muzzle = new Object3D();
  private readonly ahead = new Object3D();
  private readonly mouth = new Vector3();
  private readonly aim = new Vector3();
  private owed = 0;

  constructor() {
    this.body.add(this.trunk);
    const hide = new MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.12, bumpMap: scales(), bumpScale: 2.2 });
    // Light shines through the skin of the wings, which a warm glow stands in for.
    const membrane = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: DoubleSide, emissive: 0x4a1206, emissiveIntensity: 0.7 });
    const meshes = [new SkinnedMesh(this.trunkShape(), hide), new SkinnedMesh(this.wingShapes(), membrane)];
    this.body.add(...meshes);
    this.body.updateMatrixWorld(true);
    const skeleton = new Skeleton(this.bones);
    for (const mesh of meshes) {
      mesh.bind(skeleton);
      mesh.frustumCulled = false;
    }
    const [, , , head] = this.neck;
    const eye = new MeshBasicMaterial({ color: 0xffd23a, toneMapped: false });
    for (const side of [-1, 1]) {
      const mesh = new Mesh(new SphereGeometry(0.024, 10, 8).scale(1.4, 0.8, 0.7), eye);
      mesh.position.set(1.25, 0.56, side * 0.079).sub(NECK[3]);
      head.add(mesh);
    }
    this.muzzle.position.set(1.5, 0.47, 0).sub(NECK[3]);
    this.ahead.position.set(2.5, 0.33, 0).sub(NECK[3]);
    head.add(this.muzzle, this.ahead);
    this.pose(0);
  }

  /** Adds a bone at a point of the resting body, hung from another that turns at `origin`. */
  private bone(at: Vector3, parent?: Bone, origin = new Vector3()): Bone {
    const bone = new Bone();
    bone.position.copy(at).sub(origin);
    parent?.add(bone);
    this.bones.push(bone);
    return bone;
  }

  private chain(points: readonly Vector3[]): Bone[] {
    const chain: Bone[] = [];
    for (const [i, at] of points.entries()) chain.push(this.bone(at, chain[i - 1] ?? this.trunk, points[i - 1]));
    return chain;
  }

  private indexOf(bones: readonly Bone[]): number[] {
    return bones.map((bone) => this.bones.indexOf(bone));
  }

  private trunkShape(): BufferGeometry {
    const spine = new CatmullRomCurve3([
      new Vector3(-2.3, 0.05, 0),
      new Vector3(-1.6, 0.0, 0),
      new Vector3(-0.9, 0.0, 0),
      new Vector3(-0.3, 0, 0),
      new Vector3(0.25, 0.04, 0),
      new Vector3(0.62, 0.16, 0),
      new Vector3(0.9, 0.36, 0),
      new Vector3(1.16, 0.51, 0),
    ]);
    const girth = [0.012, 0.035, 0.065, 0.105, 0.175, 0.235, 0.215, 0.13, 0.095, 0.088];
    const radius = (t: number): number => {
      const at = Math.min(girth.length - 1.001, t * (girth.length - 1));
      const i = Math.floor(at);
      return MathUtils.lerp(girth[i], girth[i + 1], MathUtils.smootherstep(at - i, 0, 1) * 0.5 + (at - i) * 0.5);
    };
    const hide = (at: Vector3, normal: Vector3): number => {
      if (normal.y < -0.62) return HIDE.belly;
      return normal.y > 0.45 || at.x < -1.7 ? HIDE.back : HIDE.flank;
    };
    const trunk = this.indexOf([this.trunk])[0];
    const tail = this.indexOf(this.tail);
    const neck = this.indexOf(this.neck);
    const byLength: Weights = ({ x }) =>
      x < 0 ? along(-x, TAIL.map((p) => -p.x), [trunk, ...tail]) : along(x, NECK.map((p) => p.x), [trunk, ...neck]);
    const follow = (bone: Bone): Weights => {
      const [i] = this.indexOf([bone]);
      return () => [[i, 1]];
    };
    const parts: BufferGeometry[] = [skin(paint(taper(spine, radius, 72, 16), hide), byLength)];

    const cone = (r: number, length: number, at: Vector3, out: Vector3, color: number, sides = 6): BufferGeometry => {
      const shape = new ConeGeometry(r, length, sides).translate(0, length / 2, 0);
      const turn = new Object3D();
      turn.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), out.clone().normalize());
      return paint(shape.applyQuaternion(turn.quaternion).translate(at.x, at.y, at.z), color);
    };
    // A crest from the neck to the end of the tail, tallest over the shoulders.
    for (let i = 0; i < 30; i++) {
      const t = 0.06 + (i / 29) * 0.86;
      const at = spine.getPointAt(t);
      const ahead = spine.getTangentAt(t);
      const up = new Vector3(-ahead.y, ahead.x, 0);
      const size = 0.05 + 0.11 * Math.sin(t * Math.PI) ** 1.5;
      const root = at.addScaledVector(up, radius(t) * 0.93);
      parts.push(skin(cone(size * 0.3, size, root, up.addScaledVector(ahead, -0.75), HIDE.claw), () => byLength(root)));
    }
    // A flat spade ends the tail.
    parts.push(
      skin(paint(new ConeGeometry(0.13, 0.34, 4).rotateZ(Math.PI / 2).scale(1, 0.2, 1).translate(-2.38, 0.05, 0), HIDE.back), byLength),
    );

    const limb = (points: Vector3[], thick: number): void => {
      const curve = new CatmullRomCurve3(points);
      parts.push(skin(paint(taper(curve, (t) => thick * (1 - 0.66 * Math.min(1, t * 1.35)), 14, 9), HIDE.flank), follow(this.trunk)));
      const paw = points[points.length - 1];
      for (const spread of [-0.5, 0, 0.5]) {
        parts.push(skin(cone(0.017, 0.11, paw, new Vector3(0.9, -0.55, spread), HIDE.claw), follow(this.trunk)));
      }
    };
    for (const side of [-1, 1]) {
      const z = (n: number): number => n * side;
      limb([new Vector3(-0.38, 0, z(0.12)), new Vector3(-0.42, -0.2, z(0.24)), new Vector3(-0.72, -0.27, z(0.22)), new Vector3(-0.9, -0.36, z(0.2))], 0.125);
      limb([new Vector3(0.3, -0.02, z(0.13)), new Vector3(0.2, -0.22, z(0.23)), new Vector3(0.36, -0.34, z(0.2)), new Vector3(0.47, -0.36, z(0.18))], 0.09);
    }

    // The head: skull, brow, snout, nostrils and horns turn together.
    const head = follow(this.neck[3]);
    const skull = [
      new SphereGeometry(0.115, 18, 14).scale(1.25, 0.86, 0.92).translate(1.2, 0.525, 0),
      taper(new CatmullRomCurve3([new Vector3(1.22, 0.525, 0), new Vector3(1.36, 0.515, 0), new Vector3(1.5, 0.49, 0), new Vector3(1.545, 0.485, 0)]), (t) => 0.088 - 0.045 * Math.min(1, t * 1.05), 14, 12),
      ...[-1, 1].flatMap((side) => [
        new SphereGeometry(0.04, 12, 8).scale(1.8, 0.7, 0.8).rotateZ(-0.25).translate(1.24, 0.595, side * 0.066),
        new SphereGeometry(0.019, 10, 8).scale(1.3, 1, 1).translate(1.5, 0.527, side * 0.03),
      ]),
    ];
    for (const part of skull) parts.push(skin(paint(part, (_, normal) => (normal.y > 0.35 ? HIDE.back : HIDE.flank)), head));
    for (const side of [-1, 1]) {
      const horn = new CatmullRomCurve3([
        new Vector3(1.15, 0.59, side * 0.06),
        new Vector3(1.02, 0.7, side * 0.1),
        new Vector3(0.86, 0.75, side * 0.14),
        new Vector3(0.72, 0.84, side * 0.15),
      ]);
      parts.push(skin(paint(taper(horn, (t) => 0.034 * (1 - t) + 0.003, 14, 8), HIDE.horn), head));
      for (const [x, y, reach] of [[1.12, 0.5, 0.13], [1.14, 0.44, 0.1]] as const) {
        parts.push(skin(cone(0.02, reach, new Vector3(x, y, side * 0.09), new Vector3(-1, 0.1, side * 0.6), HIDE.horn), head));
      }
      for (let i = 0; i < 4; i++) {
        const at = new Vector3(1.33 + i * 0.058, 0.462, side * (0.06 - i * 0.008));
        parts.push(skin(cone(0.011, 0.05, at, new Vector3(0, -1, 0), HIDE.horn, 5), head));
      }
    }
    // The lower jaw hangs from its own bone.
    const jaw = follow(this.jaw);
    const chin = new CatmullRomCurve3([new Vector3(1.14, 0.45, 0), new Vector3(1.32, 0.425, 0), new Vector3(1.5, 0.435, 0)]);
    parts.push(skin(paint(taper(chin, (t) => 0.056 - 0.03 * t, 12, 10), (_, normal) => (normal.y > 0.3 ? 0x8f1f22 : HIDE.belly)), jaw));
    for (const side of [-1, 1]) {
      parts.push(skin(cone(0.01, 0.045, new Vector3(1.47, 0.445, side * 0.022), new Vector3(0, 1, 0), HIDE.horn, 5), jaw));
    }
    return mergeGeometries(parts);
  }

  /** Both wings: an arm, four fingers, and skin that sags between them. */
  private wingShapes(): BufferGeometry {
    const parts: BufferGeometry[] = [];
    // Points are [forward, outward] from the shoulder.
    const front = new CatmullRomCurve3([[0.05, 0], [0.16, 0.3], [0.34, 0.62], [0.36, 1.05], [0.12, 1.55], [-0.42, 2.0]].map(([x, z]) => new Vector3(x, 0, z)));
    const wrist = new Vector3(0.34, 0, 0.62);
    const ends = [[-0.72, 0.02], [-0.86, 0.5], [-0.95, 1.0], [-0.82, 1.52], [-0.42, 2.0]].map(([x, z]) => new Vector3(x, 0, z));
    const back = (u: number, out: Vector3): Vector3 => {
      const at = Math.min(ends.length - 1.0001, u * (ends.length - 1));
      const i = Math.floor(at);
      const scallop = Math.sin((at - i) * Math.PI);
      out.lerpVectors(ends[i], ends[i + 1], at - i);
      out.x += 0.17 * scallop;
      return out;
    };
    this.wings.forEach((chain, w) => {
      const side = w ? -1 : 1;
      const bones = this.indexOf([this.trunk, ...chain]);
      const weights: Weights = ({ z }) => along(Math.abs(z) - SHOULDER.z, WING, bones);
      const settle = (shape: BufferGeometry): BufferGeometry => {
        shape.scale(1, 1, side).translate(SHOULDER.x, SHOULDER.y, side * SHOULDER.z);
        shape.computeVertexNormals();
        return shape;
      };
      const leading = new Vector3();
      const trailing = new Vector3();
      const skinShape = new PlaneGeometry(1, 1, 32, 7);
      sheetPoints(32, 7, (u, v, out) => {
        front.getPoint(u, leading);
        back(u, trailing);
        out.lerpVectors(leading, trailing, v);
        out.y = -0.075 * Math.abs(Math.sin(u * 4 * Math.PI)) * Math.sin(Math.min(1, v * 1.2) * Math.PI) - 0.05 * v;
      }, skinShape.attributes.position);
      const tone = (at: Vector3): number => (Math.abs(at.z) < 0.45 ? 0x8a2c1c : Math.abs(at.z) < 1.4 ? 0xb8482a : 0xd06a35);
      parts.push(skin(paint(settle(skinShape), tone), weights));
      const arm = new CatmullRomCurve3(Array.from({ length: 12 }, (_, i) => front.getPoint(i / 11)));
      parts.push(skin(paint(settle(taper(arm, (t) => 0.052 * (1 - t) + 0.008, 30, 8)), HIDE.back), weights));
      for (const end of ends.slice(1, 4)) {
        const middle = wrist.clone().lerp(end, 0.5).add(new Vector3(0.08, 0.02, 0.05));
        parts.push(skin(paint(settle(taper(new CatmullRomCurve3([wrist, middle, end]), (t) => 0.024 * (1 - t) + 0.005, 14, 6)), HIDE.back), weights));
      }
      const thumb = new ConeGeometry(0.02, 0.15, 6).rotateZ(-Math.PI / 2 + 0.4).translate(0.44, 0.03, 0.6);
      parts.push(skin(paint(settle(thumb), HIDE.horn), weights));
    });
    return mergeGeometries(parts);
  }

  pose(time: number): void {
    const breath = within(time + BREATH_OFFSET, BREATH_EVERY);
    const inhale = swell(breath, 0, 0.8, 0.95, 1.25);
    const blow = swell(breath, 0.95, 1.25, 2.8, 3.5);
    // It beats its wings for a while, then glides. It always beats them while breathing fire.
    const effort = Math.max(blow, 0.25 + 0.75 * MathUtils.smoothstep(Math.sin(time * 0.42), -0.45, 0.25));
    const beat = time * 4.6;
    this.trunk.position.y = -Math.sin(beat - 0.5) * 0.07 * effort;
    this.trunk.rotation.z = 0.05 * Math.sin(time * 0.7) + 0.12 * inhale;
    this.wings.forEach(([arm, hand, tip], w) => {
      const side = w ? 1 : -1;
      arm.rotation.x = side * (0.2 + Math.sin(beat) * 0.62 * effort);
      hand.rotation.x = side * (-0.1 + Math.sin(beat - 0.75) * 0.5 * effort);
      tip.rotation.x = side * (-0.12 + Math.sin(beat - 1.4) * 0.42 * effort);
      // The wing folds back a little on the way up.
      arm.rotation.y = -side * Math.max(0, Math.cos(beat)) * 0.16 * effort;
    });
    this.tail.forEach((bone, i) => {
      bone.rotation.y = Math.sin(time * 1.5 - i * 0.75) * (0.09 + i * 0.025);
      bone.rotation.z = Math.sin(time * 1.1 - i * 0.6) * 0.06;
    });
    this.neck.forEach((bone, i) => {
      const head = i === 3;
      bone.rotation.y = Math.sin(time * 0.8 - i * 0.5) * 0.07 + blow * Math.sin(breath * 3.4) * 0.09;
      bone.rotation.z = Math.sin(time * 1.3 - i * 0.6) * 0.04 + (head ? -0.5 : 0.24) * inhale + (head ? 0.12 : -0.12) * blow;
    });
    this.jaw.rotation.z = -0.05 - 0.03 * Math.sin(time * 2) - 0.22 * inhale - 0.4 * blow;
  }

  breathe(time: number, dt: number, wisps: Wisps): void {
    const breath = within(time + BREATH_OFFSET, BREATH_EVERY);
    if (breath < 1.1 || breath > 2.95) {
      this.owed = 0;
      return;
    }
    this.body.updateWorldMatrix(true, true);
    this.muzzle.getWorldPosition(this.mouth);
    this.ahead.getWorldPosition(this.aim).sub(this.mouth).normalize();
    this.owed += dt * 120;
    for (; this.owed >= 1; this.owed--) {
      const speed = 3.6 + Math.random() * 2;
      const stray = (): number => (Math.random() - 0.5) * 0.85;
      const velocity = this.aim.clone().multiplyScalar(speed).add(new Vector3(stray(), stray(), stray()));
      // Puffs born between two frames start a little further on, so the jet has no gaps.
      const at = this.mouth.clone().addScaledVector(velocity, Math.random() * dt);
      wisps.emit('fire', at, velocity, 0.5 + Math.random() * 0.45, 0.16, 0.75 + Math.random() * 0.4);
    }
  }
}
