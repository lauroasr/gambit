import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  type ColorRepresentation,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  DoubleSide,
  Points,
  PointsMaterial,
  type Scene,
  Vector3,
} from 'three';
import { glow } from './textures';

interface Shard {
  position: Vector3;
  velocity: Vector3;
  spin: Vector3;
  rotation: Vector3;
  size: number;
  age: number;
  life: number;
}

/** Pool of tumbling instanced bits with gravity and a floor. */
class ShardPool {
  private readonly shards: (Shard | null)[];
  private readonly mesh: InstancedMesh;
  private readonly dummy = new Object3D();
  private next = 0;
  private readonly gravity: number;
  private readonly drag: number;
  active = 0;

  constructor(scene: Scene, mesh: InstancedMesh, gravity: number, drag: number) {
    this.mesh = mesh;
    this.gravity = gravity;
    this.drag = drag;
    this.shards = new Array<Shard | null>(mesh.count).fill(null);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < mesh.count; i++) {
      mesh.setMatrixAt(i, this.dummy.matrix);
      mesh.setColorAt(i, new Color(0xffffff));
    }
    scene.add(mesh);
  }

  emit(shard: Shard, color: Color): void {
    const slot = this.next;
    this.next = (this.next + 1) % this.shards.length;
    this.shards[slot] = shard;
    this.mesh.setColorAt(slot, color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
    this.active++;
  }

  step(dt: number): void {
    if (!this.mesh.visible) return;
    let alive = 0;
    const floor = 0.03;
    this.shards.forEach((s, i) => {
      if (!s) return;
      s.age += dt;
      s.velocity.y -= this.gravity * dt;
      s.velocity.multiplyScalar(Math.max(0, 1 - this.drag * dt));
      s.position.addScaledVector(s.velocity, dt);
      s.rotation.addScaledVector(s.spin, dt);
      const overBoard = Math.abs(s.position.x) < 4.7 && Math.abs(s.position.z) < 4.7;
      if (overBoard && s.position.y < floor && s.velocity.y < 0) {
        s.position.y = floor;
        s.velocity.y *= -0.35;
        s.velocity.x *= 0.6;
        s.velocity.z *= 0.6;
        s.spin.multiplyScalar(0.5);
      }
      const left = 1 - s.age / s.life;
      this.dummy.position.copy(s.position);
      this.dummy.rotation.set(s.rotation.x, s.rotation.y, s.rotation.z);
      this.dummy.scale.setScalar(left <= 0 ? 0 : s.size * Math.min(1, left * 3));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      if (left <= 0) this.shards[i] = null;
      else alive++;
    });
    this.active = alive;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!alive) this.mesh.visible = false;
  }
}

const spread = (amount: number): number => (Math.random() * 2 - 1) * amount;

/** Shattering pieces, victory confetti and drifting dust. */
export class Effects {
  private readonly chips: ShardPool;
  private readonly confetti: ShardPool;
  private readonly dust: Points;
  private readonly dustSpeed: Float32Array;
  private time = 0;

  constructor(scene: Scene) {
    const chip = new InstancedMesh(
      new IcosahedronGeometry(1, 0),
      new MeshStandardMaterial({ roughness: 0.35, flatShading: true }),
      140,
    );
    chip.castShadow = true;
    this.chips = new ShardPool(scene, chip, 11, 0.4);
    const paper = new InstancedMesh(
      new PlaneGeometry(1, 0.6),
      new MeshStandardMaterial({ metalness: 0.75, roughness: 0.3, side: DoubleSide }),
      260,
    );
    this.confetti = new ShardPool(scene, paper, 2.4, 1.1);

    const count = 90;
    const positions = new Float32Array(count * 3);
    this.dustSpeed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions.set([spread(9), Math.random() * 7 - 0.4, spread(9)], i * 3);
      this.dustSpeed[i] = 0.05 + Math.random() * 0.12;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    this.dust = new Points(
      geometry,
      new PointsMaterial({
        map: glow(64),
        color: 0xffd9a0,
        size: 0.07,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    this.dust.frustumCulled = false;
    scene.add(this.dust);
  }

  /** True while shards or confetti are in flight. */
  get busy(): boolean {
    return this.chips.active > 0 || this.confetti.active > 0;
  }

  get drifting(): boolean {
    return this.dust.visible;
  }

  setDust(visible: boolean): void {
    this.dust.visible = visible;
  }

  /** Breaks a piece into stone chips and brass, pushed along `push`. */
  shatter(at: Vector3, height: number, color: ColorRepresentation, push: Vector3): void {
    const stone = new Color(color);
    const metal = new Color(0xd8a44e);
    for (let i = 0; i < 34; i++) {
      const up = Math.random() * height;
      this.chips.emit(
        {
          position: new Vector3(at.x + spread(0.16), at.y + up + 0.05, at.z + spread(0.16)),
          velocity: new Vector3(push.x * 2.2 + spread(1.9), 1.2 + Math.random() * 3, push.z * 2.2 + spread(1.9)),
          spin: new Vector3(spread(12), spread(12), spread(12)),
          rotation: new Vector3(spread(3), spread(3), spread(3)),
          size: 0.03 + Math.random() * 0.075,
          age: 0,
          life: 0.9 + Math.random() * 0.8,
        },
        i % 7 === 0 ? metal : stone,
      );
    }
  }

  /** Brass and ivory confetti raining over the board. */
  celebrate(): void {
    const palette = [0xe5b25a, 0xf0e2c6, 0x4f9c7c, 0xc98a3c].map((hex) => new Color(hex));
    for (let i = 0; i < 240; i++) {
      this.confetti.emit(
        {
          position: new Vector3(spread(5), 5 + Math.random() * 5, spread(5)),
          velocity: new Vector3(spread(1.5), -Math.random(), spread(1.5)),
          spin: new Vector3(spread(7), spread(7), spread(7)),
          rotation: new Vector3(spread(3), spread(3), spread(3)),
          size: 0.08 + Math.random() * 0.1,
          age: 0,
          life: 4 + Math.random() * 3,
        },
        palette[i % palette.length],
      );
    }
  }

  step(dt: number): void {
    this.time += dt;
    this.chips.step(dt);
    this.confetti.step(dt);
    if (!this.dust.visible) return;
    const position = this.dust.geometry.attributes.position as BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i) + this.dustSpeed[i] * dt;
      position.setY(i, y > 7 ? -0.4 : y);
      position.setX(i, position.getX(i) + Math.sin(this.time * 0.4 + i) * 0.04 * dt);
    }
    position.needsUpdate = true;
  }
}
