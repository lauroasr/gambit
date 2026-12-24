import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { Dragon } from './dragon';
import type { Flyer } from './flyer';
import { glow, runes } from './textures';
import { Wisps } from './wisps';
import { Witch } from './witch';

const CANDLES = 16;
const STARS = 170;

/** What surrounds the board in the witchcraft style. It all stays clear of the squares. */
export class Ambience extends Group {
  private readonly circle: Mesh;
  private readonly wax: InstancedMesh;
  private readonly wicks: InstancedMesh;
  private readonly flames: Points;
  private readonly candles: { at: Vector3; phase: number }[];
  private readonly flyers: readonly Flyer[] = [new Dragon(), new Witch()];
  private readonly wisps = new Wisps();
  private time = 0;
  private readonly placing = new Matrix4();

  constructor() {
    super();
    this.circle = new Mesh(
      new CircleGeometry(9.4, 72),
      new MeshBasicMaterial({
        map: runes(),
        color: 0x9a7bff,
        transparent: true,
        opacity: 0.4,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.circle.rotation.x = -Math.PI / 2;
    this.circle.position.y = -0.52;

    this.candles = Array.from({ length: CANDLES }, (_, i) => {
      const angle = ((i + 0.5) / CANDLES) * Math.PI * 2;
      const radius = 6.6 + (i % 3) * 0.75;
      return {
        at: new Vector3(Math.cos(angle) * radius, 0.5 + ((i * 7) % 5) * 0.32, Math.sin(angle) * radius),
        phase: i * 1.7,
      };
    });
    this.wax = new InstancedMesh(
      new CylinderGeometry(0.075, 0.085, 0.5, 12),
      new MeshStandardMaterial({ color: 0xf3e6c8, roughness: 0.6, emissive: 0xffa040, emissiveIntensity: 0.22 }),
      CANDLES,
    );
    this.wax.frustumCulled = false;
    this.flames = this.points(CANDLES, 0.75, 0xffb050);
    this.wicks = new InstancedMesh(
      new SphereGeometry(0.045, 10, 8).scale(1, 2.3, 1),
      new MeshBasicMaterial({ color: 0xffdc8f, toneMapped: false }),
      CANDLES,
    );
    this.wicks.frustumCulled = false;
    this.add(this.circle, this.wax, this.wicks, this.flames, this.stars());

    for (const { body } of this.flyers) this.add(body);
    this.add(this.wisps);
    this.step(0);
  }

  private points(count: number, size: number, color: number): Points {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    const material = new PointsMaterial({
      map: glow(64),
      color,
      size,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    return points;
  }

  /** The camera mostly looks down, so the night sky lies below the table. */
  private stars(): Points {
    const stars = this.points(STARS, 0.3, 0xcfc2ff);
    const position = stars.geometry.attributes.position as BufferAttribute;
    for (let i = 0; i < STARS; i++) {
      const angle = i * 2.39996;
      const radius = 9 + 24 * Math.sqrt(i / STARS);
      position.setXYZ(i, Math.cos(angle) * radius, -2 - ((i * 13) % 29) * 0.3, Math.sin(angle) * radius);
    }
    return stars;
  }

  /** Poses everything for a moment in time. */
  step(time: number): void {
    // The time stands still while another style is shown.
    const dt = MathUtils.clamp(time - this.time, 0, 0.1);
    this.time = time;
    this.circle.rotation.z = time * 0.03;
    const flame = this.flames.geometry.attributes.position as BufferAttribute;
    this.candles.forEach(({ at, phase }, i) => {
      const y = at.y + Math.sin(time * 0.8 + phase) * 0.12;
      this.wax.setMatrixAt(i, this.placing.makeTranslation(at.x, y, at.z));
      const x = at.x + Math.sin(time * 9 + phase) * 0.008;
      this.wicks.setMatrixAt(i, this.placing.makeTranslation(x, y + 0.34, at.z));
      flame.setXYZ(i, x, y + 0.36, at.z);
    });
    this.wax.instanceMatrix.needsUpdate = this.wicks.instanceMatrix.needsUpdate = flame.needsUpdate = true;
    (this.flames.material as PointsMaterial).size = 0.75 + Math.sin(time * 11) * 0.04 + Math.sin(time * 17.3) * 0.03;
    for (const flyer of this.flyers) {
      const { body, radius, height, speed } = flyer;
      const angle = time * speed + radius;
      body.position.set(Math.cos(angle) * radius, height + Math.sin(time * 0.9 + radius) * 0.3, Math.sin(angle) * radius);
      // Bodies point along +x; this turns them along the circle, banking inward.
      body.rotation.set(0, -angle - Math.sign(speed) * (Math.PI / 2), 0);
      body.rotateX(Math.sign(speed) * 0.25);
      flyer.pose(time);
      flyer.breathe(time, dt, this.wisps);
    }
    this.wisps.step(dt);
  }
}
