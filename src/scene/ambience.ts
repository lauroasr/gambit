import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { hat, stick, wing } from './enchanted';
import { join, taper } from './shapes';
import { glow, runes } from './textures';

const CANDLES = 16;
const STARS = 170;

/** Something that circles the table. */
interface Flyer {
  body: Group;
  wings: Mesh[];
  radius: number;
  height: number;
  /** Radians a second. Negative flies the other way round. */
  speed: number;
}

/** What surrounds the board in the witchcraft style. It all stays clear of the squares. */
export class Ambience extends Group {
  private readonly circle: Mesh;
  private readonly wax: InstancedMesh;
  private readonly wicks: InstancedMesh;
  private readonly flames: Points;
  private readonly candles: { at: Vector3; phase: number }[];
  private readonly flyers: Flyer[];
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

    this.flyers = [
      { ...this.dragon(), radius: 7.9, height: 1.5, speed: 0.24 },
      { body: this.witch(), wings: [], radius: 9.2, height: 2.0, speed: -0.33 },
    ];
    for (const { body } of this.flyers) this.add(body);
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

  private dragon(): Pick<Flyer, 'body' | 'wings'> {
    const hide = new MeshStandardMaterial({ color: 0x53408c, roughness: 0.45, metalness: 0.2, side: DoubleSide });
    const spine = new CatmullRomCurve3([
      new Vector3(-1.05, 0.02, 0),
      new Vector3(-0.6, -0.05, 0),
      new Vector3(0, 0, 0),
      new Vector3(0.35, 0.14, 0),
      new Vector3(0.62, 0.12, 0),
    ]);
    const parts = [
      taper(spine, (t) => 0.012 + 0.13 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.86) ** 1.6, 30, 10),
      new SphereGeometry(0.085, 14, 10).scale(1.5, 0.8, 0.9).translate(0.7, 0.13, 0),
      new ConeGeometry(0.09, 0.2, 3).rotateZ(Math.PI / 2).scale(1, 0.25, 1).translate(-1.08, 0.02, 0),
      ...[-1, 1].map((side) => new ConeGeometry(0.022, 0.17, 7).rotateZ(1.2).translate(0.6, 0.22, side * 0.05)),
    ];
    const body = new Group();
    body.add(new Mesh(join(parts), hide));
    const sheet = wing().scale(2.1, 2.1, 2.1);
    const wings = [1, -1].map((side) => {
      const mesh = new Mesh(sheet, hide);
      mesh.position.set(0.05, 0.06, side * 0.06);
      mesh.scale.z = side;
      body.add(mesh);
      return mesh;
    });
    return { body, wings };
  }

  /** A witch on her broomstick, with a lantern hanging from it. */
  private witch(): Group {
    const cloth = new MeshStandardMaterial({ color: 0x3a2b66, roughness: 0.6, side: DoubleSide });
    const straw = new MeshStandardMaterial({ color: 0xd9a95a, roughness: 0.7 });
    const { felt, ribbon } = hat(0.19, 0.32, -0.12, 0.6);
    const cloak = taper(
      new CatmullRomCurve3([new Vector3(0.06, 0.46, 0), new Vector3(-0.06, 0.22, 0), new Vector3(-0.42, 0.12, 0)]),
      (t) => 0.07 + 0.11 * t,
      12,
      12,
    );
    const body = new Group();
    const arm = stick(new Vector3(0.05, 0.36, 0.05), new Vector3(0.36, 0.05, 0), 0.035, 0.02);
    body.add(new Mesh(join([cloak, arm, new SphereGeometry(0.085, 14, 10).translate(0.07, 0.53, 0), ...felt]), cloth));
    const twigs = new ConeGeometry(0.12, 0.42, 10).rotateZ(-Math.PI / 2).translate(-0.72, 0, 0);
    body.add(new Mesh(join([stick(new Vector3(-0.6, 0, 0), new Vector3(0.75, 0.04, 0), 0.022), twigs, ribbon]), straw));
    const lantern = new Mesh(new SphereGeometry(0.05, 12, 8), new MeshBasicMaterial({ color: 0xffd27a, toneMapped: false }));
    lantern.position.set(0.7, -0.09, 0);
    body.add(lantern);
    return body;
  }

  /** Poses everything for a moment in time. */
  step(time: number): void {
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
    for (const { body, wings, radius, height, speed } of this.flyers) {
      const angle = time * speed + radius;
      body.position.set(Math.cos(angle) * radius, height + Math.sin(time * 0.9 + radius) * 0.3, Math.sin(angle) * radius);
      // Bodies point along +x; this turns them along the circle, banking inward.
      body.rotation.set(0, -angle - Math.sign(speed) * (Math.PI / 2), 0);
      body.rotateX(Math.sign(speed) * 0.25);
      const beat = Math.sin(time * 5.2) * 0.55 - 0.15;
      wings.forEach((mesh, i) => (mesh.rotation.x = i ? -beat : beat));
    }
  }
}
