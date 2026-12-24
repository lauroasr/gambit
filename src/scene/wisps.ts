import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, PointsMaterial, type Vector3 } from 'three';
import { glow } from './textures';

const COUNT = 320;

/** The colours a wisp passes through as it ages. Light is added up, so black means gone. */
const RAMPS = {
  fire: [0xfff0b0, 0xffb03a, 0xf0500f, 0x7a1404, 0x000000],
  spell: [0xffffff, 0xff9cf0, 0xa56bff, 0x3a1f8f, 0x000000],
  stardust: [0xfff3c8, 0xe0b04a, 0x7a4a1c, 0x000000],
} satisfies Record<string, number[]>;
export type WispKind = keyof typeof RAMPS;
const COLORS = Object.fromEntries(
  Object.entries(RAMPS).map(([kind, hexes]) => [kind, hexes.map((hex) => new Color(hex))]),
) as Record<WispKind, Color[]>;

interface Wisp {
  kind: WispKind;
  age: number;
  life: number;
  from: number;
  to: number;
  velocity: Vector3;
}

/**
 * Puffs of fire and magic that grow and cool as they fly. They are apart from
 * `Effects`, because those keep the table at full frame rate and redraw shadows.
 */
export class Wisps extends Points<BufferGeometry, PointsMaterial> {
  private readonly wisps = new Array<Wisp | null>(COUNT).fill(null);
  private readonly tint = new Color();
  private next = 0;

  constructor() {
    const geometry = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['color', 3], ['size', 1]] as const) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(COUNT * size), size));
    }
    const material = new PointsMaterial({
      map: glow(64),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    // Each point has a size of its own, which the material does not offer.
    material.onBeforeCompile = (shader): void => {
      shader.vertexShader = shader.vertexShader.replace('uniform float size;', 'attribute float size;');
    };
    super(geometry, material);
    this.frustumCulled = false;
  }

  /** Wisps in flight. */
  get active(): number {
    return this.wisps.reduce((sum, wisp) => sum + (wisp ? 1 : 0), 0);
  }

  /** Releases a wisp that grows `from` one size `to` another over its `life` in seconds. */
  emit(kind: WispKind, at: Vector3, velocity: Vector3, life: number, from: number, to: number): void {
    const i = this.next;
    this.next = (i + 1) % COUNT;
    this.wisps[i] = { kind, age: 0, life, from, to, velocity };
    this.geometry.attributes.position.setXYZ(i, at.x, at.y, at.z);
  }

  step(dt: number): void {
    const { position, color, size } = this.geometry.attributes;
    this.wisps.forEach((wisp, i) => {
      if (!wisp) return;
      wisp.age += dt;
      const t = Math.min(1, wisp.age / wisp.life);
      const { velocity: v } = wisp;
      v.multiplyScalar(Math.max(0, 1 - 1.9 * dt));
      // Hot air rises.
      if (wisp.kind === 'fire') v.y += 1.5 * dt;
      position.setXYZ(i, position.getX(i) + v.x * dt, position.getY(i) + v.y * dt, position.getZ(i) + v.z * dt);
      const ramp = COLORS[wisp.kind];
      const at = t * (ramp.length - 1);
      const step = Math.min(ramp.length - 2, Math.floor(at));
      this.tint.lerpColors(ramp[step], ramp[step + 1], at - step);
      color.setXYZ(i, this.tint.r, this.tint.g, this.tint.b);
      size.setX(i, t < 1 ? wisp.from + (wisp.to - wisp.from) * Math.sqrt(t) : 0);
      if (t >= 1) this.wisps[i] = null;
    });
    position.needsUpdate = color.needsUpdate = size.needsUpdate = true;
  }
}
