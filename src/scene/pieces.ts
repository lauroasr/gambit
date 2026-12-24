import type { Color, PieceSymbol } from 'chess.js';
import {
  type BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Path,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ENCHANTED } from './enchanted';
import { type PieceShape, band, foot, join, lathe } from './shapes';
import type { Style } from './style';

export const PIECE_HEIGHT: Record<PieceSymbol, number> = { p: 0.92, n: 1.26, b: 1.38, r: 1.08, q: 1.62, k: 1.86 };

function pawn(): PieceShape {
  const r = 0.29;
  const body = foot(r);
  body.bezierCurveTo(0.12, 0.36, 0.1, 0.48, 0.095, 0.56);
  body.lineTo(0.17, 0.585);
  body.quadraticCurveTo(0.19, 0.605, 0.16, 0.625);
  body.lineTo(0.1, 0.64);
  body.bezierCurveTo(0.22, 0.68, 0.225, 0.92, 0.001, 0.92);
  return { body: join([lathe(body)]), trim: join([band(r * 0.88, 0.155, 0.017)]) };
}

function rook(): PieceShape {
  const r = 0.34;
  const body = foot(r);
  body.bezierCurveTo(0.19, 0.4, 0.17, 0.55, 0.18, 0.72);
  body.lineTo(0.25, 0.77);
  body.quadraticCurveTo(0.275, 0.79, 0.27, 0.83);
  body.lineTo(0.27, 0.93);
  body.lineTo(0.185, 0.93);
  body.lineTo(0.185, 0.86);
  body.lineTo(0.001, 0.86);
  const parts: BufferGeometry[] = [lathe(body)];
  const count = 6;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const half = (Math.PI / count) * 0.62;
    const merlon = new Shape();
    merlon.absarc(0, 0, 0.27, a - half, a + half, false);
    merlon.absarc(0, 0, 0.185, a + half, a - half, true);
    const block = new ExtrudeGeometry(merlon, { depth: 0.15, bevelEnabled: false, curveSegments: 8 });
    parts.push(block.rotateX(-Math.PI / 2).translate(0, 0.925, 0));
  }
  return { body: join(parts), trim: join([band(r * 0.88, 0.155, 0.018), band(0.255, 0.775, 0.014)]) };
}

/** Brass line where a slanted plane would cut the bishop's head, like the classic notch. */
function mitreInlay(profile: Path): BufferGeometry {
  const outline = profile.getPoints(24).filter((point) => point.y > 0.86);
  const radiusAt = (y: number): number => {
    const i = outline.findIndex((point) => point.y >= y);
    if (i <= 0) return i === 0 ? outline[0].x : 0;
    const [low, high] = [outline[i - 1], outline[i]];
    return MathUtils.lerp(low.x, high.x, (y - low.y) / (high.y - low.y || 1));
  };
  const center = new Vector3(0.03, 1.08, 0);
  const slope = new Vector3(0.74, 0.67, 0);
  const points: Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const angle = MathUtils.lerp(-1.75, 1.75, i / 28);
    const direction = slope.clone().multiplyScalar(Math.cos(angle)).setZ(Math.sin(angle));
    let inside = 0;
    let outside = 0.5;
    for (let step = 0; step < 20; step++) {
      const middle = (inside + outside) / 2;
      const at = center.clone().addScaledVector(direction, middle);
      if (Math.hypot(at.x, at.z) < radiusAt(at.y)) inside = middle;
      else outside = middle;
    }
    points.push(center.clone().addScaledVector(direction, inside));
  }
  return new TubeGeometry(new CatmullRomCurve3(points), 40, 0.012, 6);
}

function bishop(): PieceShape {
  const r = 0.32;
  const body = foot(r);
  body.bezierCurveTo(0.13, 0.42, 0.11, 0.6, 0.1, 0.76);
  body.lineTo(0.18, 0.79);
  body.quadraticCurveTo(0.2, 0.81, 0.17, 0.835);
  body.lineTo(0.11, 0.855);
  body.bezierCurveTo(0.24, 0.94, 0.21, 1.12, 0.045, 1.28);
  body.lineTo(0.001, 1.285);
  const ball = new SphereGeometry(0.052, 20, 14).translate(0, 1.32, 0);
  return {
    body: join([lathe(body)]),
    trim: join([band(r * 0.88, 0.155, 0.018), band(0.183, 0.812, 0.014), ball, mitreInlay(body)]),
  };
}

function queen(): PieceShape {
  const r = 0.37;
  const body = foot(r);
  body.bezierCurveTo(0.14, 0.45, 0.12, 0.75, 0.115, 0.98);
  body.lineTo(0.21, 1.01);
  body.quadraticCurveTo(0.235, 1.035, 0.2, 1.06);
  body.lineTo(0.13, 1.08);
  body.bezierCurveTo(0.15, 1.2, 0.2, 1.32, 0.255, 1.44);
  body.lineTo(0.205, 1.44);
  body.quadraticCurveTo(0.17, 1.4, 0.001, 1.43);
  const geometry = new LatheGeometry(body.getPoints(6), 48);
  // Raise the rim into eight coronet points.
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const x = position.getX(i);
    const z = position.getZ(i);
    if (y < 1.38 || Math.hypot(x, z) < 0.19) continue;
    position.setY(i, y + 0.045 * Math.cos(Math.atan2(z, x) * 8));
  }
  geometry.computeVertexNormals();
  const dome = new SphereGeometry(0.15, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.41, 0);
  const trim = [band(r * 0.88, 0.155, 0.02), band(0.215, 1.035, 0.016)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    trim.push(new SphereGeometry(0.026, 8, 6).translate(Math.cos(a) * 0.243, 1.5, Math.sin(a) * 0.243));
  }
  trim.push(new SphereGeometry(0.055, 20, 14).translate(0, 1.59, 0));
  return { body: join([geometry, dome]), trim: join(trim) };
}

function king(): PieceShape {
  const r = 0.38;
  const body = foot(r);
  body.bezierCurveTo(0.16, 0.45, 0.13, 0.8, 0.125, 1.05);
  body.lineTo(0.225, 1.085);
  body.quadraticCurveTo(0.25, 1.11, 0.215, 1.135);
  body.lineTo(0.14, 1.155);
  body.bezierCurveTo(0.16, 1.28, 0.2, 1.38, 0.235, 1.47);
  body.quadraticCurveTo(0.235, 1.5, 0.2, 1.505);
  body.bezierCurveTo(0.15, 1.57, 0.08, 1.6, 0.001, 1.605);
  const upright = new RoundedBoxGeometry(0.066, 0.25, 0.066, 2, 0.028).translate(0, 1.73, 0);
  const arm = new RoundedBoxGeometry(0.18, 0.066, 0.066, 2, 0.028).translate(0, 1.755, 0);
  return {
    body: join([lathe(body)]),
    trim: join([band(r * 0.88, 0.155, 0.02), band(0.23, 1.11, 0.016), band(0.232, 1.485, 0.013), upright, arm]),
  };
}

function knight(): PieceShape {
  const r = 0.34;
  const base = foot(r);
  base.lineTo(0.2, 0.33);
  base.lineTo(0.001, 0.34);

  const head = new Shape();
  head.moveTo(0.2, 0);
  head.bezierCurveTo(0.24, 0.12, 0.16, 0.24, 0.1, 0.33);
  head.bezierCurveTo(0.07, 0.38, 0.1, 0.42, 0.15, 0.4);
  head.bezierCurveTo(0.21, 0.38, 0.25, 0.33, 0.3, 0.325);
  head.bezierCurveTo(0.37, 0.32, 0.41, 0.39, 0.385, 0.45);
  head.bezierCurveTo(0.34, 0.54, 0.24, 0.62, 0.19, 0.72);
  head.bezierCurveTo(0.17, 0.78, 0.1, 0.83, 0.02, 0.82);
  head.bezierCurveTo(-0.14, 0.8, -0.24, 0.62, -0.25, 0.42);
  head.bezierCurveTo(-0.26, 0.25, -0.22, 0.12, -0.2, 0);
  head.closePath();
  const bevel = 0.055;
  const extruded = new ExtrudeGeometry(head, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -0.02,
    bevelSegments: 4,
    curveSegments: 9,
  }).translate(0, 0, -0.07);
  // Taper linearly toward the muzzle and crown, which keeps the cheeks flat.
  const position = extruded.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const taper = 1.22 - 1.0 * Math.max(position.getX(i), -0.1) - 0.25 * position.getY(i);
    position.setZ(i, position.getZ(i) * taper);
  }
  extruded.deleteAttribute('normal');
  extruded.deleteAttribute('uv');
  const smooth = mergeVertices(extruded, 1e-4);
  smooth.computeVertexNormals();

  const parts: BufferGeometry[] = [smooth.toNonIndexed()];
  for (const side of [-1, 1]) {
    const ear = new ConeGeometry(0.045, 0.17, 14).rotateZ(-0.12).rotateX(side * 0.2);
    parts.push(ear.translate(0.055, 0.89, side * 0.062));
    parts.push(new SphereGeometry(0.115, 20, 14).scale(1, 1.05, 0.5).translate(0.06, 0.52, side * 0.096));
    parts.push(new SphereGeometry(0.03, 10, 8).scale(1, 0.8, 0.5).translate(0.345, 0.425, side * 0.062));
  }
  // The mane: overlapping locks that follow the back of the neck.
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const angle = 0.2 + t * 1.75;
    const x = 0.02 - Math.sin(angle) * 0.262;
    const y = 0.45 + Math.cos(angle) * 0.4 - t * 0.05;
    parts.push(
      new SphereGeometry(0.1, 12, 8)
        .scale(1.05, 0.5, 0.5)
        .rotateZ(angle + 1.15)
        .translate(x, y, 0),
    );
  }
  const lift = parts.map((part) => part.translate(-0.02, 0.31, 0));
  const stand = lathe(base);
  const eyes = [-1, 1].map((side) => new SphereGeometry(0.024, 12, 10).translate(0.135, 0.975, side * 0.098));
  return { body: join([stand, ...lift]), trim: join([band(r * 0.88, 0.155, 0.018), ...eyes]) };
}

const CLASSIC: Record<PieceSymbol, () => PieceShape> = { p: pawn, r: rook, n: knight, b: bishop, q: queen, k: king };
const BUILDERS: Record<Style, Record<PieceSymbol, () => PieceShape>> = { classic: CLASSIC, magic: ENCHANTED };
const cache = new Map<string, PieceShape>();

function shapeOf(type: PieceSymbol, style: Style): PieceShape {
  const key = style + type;
  let shape = cache.get(key);
  if (!shape) cache.set(key, (shape = BUILDERS[style][type]()));
  return shape;
}

type Look = ConstructorParameters<typeof MeshPhysicalMaterial>[0];
const BODY: Record<Style, Record<Color, Look>> = {
  classic: {
    w: { color: 0xe3a52f, metalness: 0.78, roughness: 0.27, clearcoat: 0.5, clearcoatRoughness: 0.2 },
    b: { color: 0x1b1a1d, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.12 },
  },
  magic: {
    w: { color: 0xe6a836, metalness: 0.62, roughness: 0.34, clearcoat: 0.4, clearcoatRoughness: 0.25 },
    b: { color: 0x2a2140, metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.14 },
  },
};
/** Chips that fly when a piece breaks. */
export const CHIP_COLOR: Record<Color, number> = { w: 0xe9b244, b: 0x2a282c };
/** The colour of each side's magic. */
export const SPELL_COLOR: Record<Color, number> = { w: 0xffc24d, b: 0x8f6bff };

const metal = (color: number, emissive: number): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, metalness: 0.7, roughness: 0.3, emissive, emissiveIntensity: 0.4, side: DoubleSide });
/** Pearl on gold and silver on black, so the two sides never share a colour. */
const TRIM: Record<Color, MeshStandardMaterial> = { w: metal(0xfff3dc, 0x5b4a30), b: metal(0xc3ccd6, 0x2b333c) };
const shine = (color: number): MeshBasicMaterial => new MeshBasicMaterial({ color, toneMapped: false });
const CROWN: Record<Color, MeshBasicMaterial> = { w: shine(0xffe9a8), b: shine(0xb79cff) };
/** Each kind glows in its own colour, on both sides, which helps to tell them apart. Kings glow like their side. */
const LIGHT: Record<Exclude<PieceSymbol, 'k'>, MeshBasicMaterial> = {
  p: shine(0x62d67c),
  n: shine(0xff7a3a),
  b: shine(0x86d4ff),
  r: shine(0xffc863),
  q: shine(0xff86d8),
};
const ghost = new MeshStandardMaterial({
  color: 0xffd98a,
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
  roughness: 0.5,
});

let clearcoat = true;
/** Drops the costly lacquer layer from pieces made from now on. */
export function useSimpleMaterials(): void {
  clearcoat = false;
}

/** A piece on the board. Its body material is its own, so it can glow alone. */
export class PieceModel extends Group {
  readonly kind: PieceSymbol;
  readonly color: Color;
  private readonly material: MeshPhysicalMaterial;
  private readonly wings: Mesh[] = [];

  constructor(kind: PieceSymbol, color: Color, style: Style) {
    super();
    this.kind = kind;
    this.color = color;
    this.material = new MeshPhysicalMaterial(BODY[style][color]);
    if (!clearcoat) this.material.clearcoat = 0;
    const { body, trim, light, wing } = shapeOf(kind, style);
    const solid = new Mesh(body, this.material);
    solid.castShadow = solid.receiveShadow = true;
    const detail = new Mesh(trim, TRIM[color]);
    detail.castShadow = true;
    this.add(solid, detail);
    if (light) this.add(new Mesh(light, kind === 'k' ? CROWN[color] : LIGHT[kind]));
    if (wing) {
      for (const side of [1, -1]) {
        const mesh = new Mesh(wing.geometry, this.material);
        mesh.position.copy(wing.at);
        mesh.position.z *= side;
        mesh.scale.z = side;
        mesh.castShadow = true;
        this.wings.push(mesh);
        this.add(mesh);
      }
      this.flap(0);
    }
    this.rotation.y = this.restAngle;
  }

  /** Knights stand three-quarters on, so the profile reads from both sides. */
  get restAngle(): number {
    if (this.kind === 'n') return this.color === 'w' ? Math.PI * 0.8 : -Math.PI * 0.2;
    return 0;
  }

  /** True for a dragon, which flies and breathes fire. */
  get winged(): boolean {
    return this.wings.length > 0;
  }

  /** Sets the wings: 0 is folded up at rest, 1 is spread flat. */
  flap(spread: number): void {
    const [right, left] = this.wings;
    if (!right || !left) return;
    const angle = -1.0 + spread * 1.15;
    right.rotation.x = angle;
    left.rotation.x = -angle;
  }

  /** Warms the piece from within; 0 turns it off. */
  setGlow(color: number, strength: number): void {
    this.material.emissive.setHex(color);
    this.material.emissiveIntensity = strength;
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** See-through copy used to preview where a piece would land. */
export function ghostOf(kind: PieceSymbol, angle: number, style: Style): Group {
  const group = new Group();
  const shape = shapeOf(kind, style);
  group.add(new Mesh(shape.body, ghost), new Mesh(shape.trim, ghost));
  group.rotation.y = angle;
  return group;
}
