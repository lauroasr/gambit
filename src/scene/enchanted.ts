import type { PieceSymbol } from 'chess.js';
import {
  BoxGeometry,
  type BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Matrix4,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { type PieceShape, band, foot, join, lathe, taper } from './shapes';

/**
 * The witchcraft set: hooded apprentices, wizards, witches, a sorcerer king,
 * towers and dragons. Every piece is as tall as its classic counterpart, so
 * taps and cameras work the same in both styles.
 */

const ball = (radius: number, x: number, y: number, z: number): BufferGeometry =>
  new SphereGeometry(radius, 18, 12).translate(x, y, z);

/** A straight stick between two points. */
export function stick(from: Vector3, to: Vector3, radius: number, end = radius): BufferGeometry {
  return taper(new CatmullRomCurve3([from, to]), (t) => radius + (end - radius) * t, 2, 8);
}

/** A robe that falls from the shoulders to the foot of the piece. */
function robe(r: number, shoulder: number, height: number): BufferGeometry {
  const path = foot(r);
  // Narrow at the belt, wide at the hem and the shoulders.
  path.bezierCurveTo(r * 0.5, height * 0.42, shoulder * 0.62, height * 0.52, shoulder * 0.66, height * 0.62);
  path.bezierCurveTo(shoulder * 0.7, height * 0.72, shoulder * 1.02, height * 0.8, shoulder, height * 0.9);
  path.quadraticCurveTo(shoulder * 0.95, height * 0.98, 0.001, height);
  return lathe(path);
}

/** A wide sleeve from a shoulder to a hand. */
function sleeve(shoulder: Vector3, hand: Vector3): BufferGeometry {
  const elbow = shoulder.clone().lerp(hand, 0.5).add(new Vector3(0, -0.07, 0));
  return taper(new CatmullRomCurve3([shoulder, elbow, hand]), (t) => 0.05 + 0.022 * t, 10, 10);
}

/** A pointed hat with a wide brim and a tip that has flopped to one side. */
export function hat(brim: number, height: number, bend: number, y: number): { felt: BufferGeometry[]; ribbon: BufferGeometry } {
  const disc = new Path();
  disc.moveTo(0.001, 0.02);
  disc.lineTo(brim * 0.6, 0.012);
  disc.quadraticCurveTo(brim, -0.012, brim, -0.02);
  disc.quadraticCurveTo(brim * 0.95, -0.03, brim * 0.6, -0.01);
  disc.lineTo(0.001, -0.005);
  const base = brim * 0.56;
  const cone = new ConeGeometry(base, height, 22, 10).translate(0, height / 2, 0);
  const { position } = cone.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / height;
    position.setX(i, position.getX(i) + bend * t * t);
    position.setZ(i, position.getZ(i) + bend * 0.35 * Math.sin(t * Math.PI));
  }
  cone.computeVertexNormals();
  return { felt: [lathe(disc).translate(0, y, 0), cone.translate(0, y, 0)], ribbon: band(base * 0.93, y + height * 0.09, 0.017) };
}

function apprentice(): PieceShape {
  const { felt, ribbon } = hat(0.2, 0.3, 0.07, 0.63);
  const tip = new Vector3(0.24, 0.6, 0.06);
  return {
    body: join([robe(0.29, 0.13, 0.52), ball(0.095, 0, 0.565, 0), ...felt]),
    trim: join([band(0.255, 0.155, 0.015), ribbon, stick(new Vector3(0.1, 0.4, 0.05), tip, 0.014, 0.008)]),
    light: join([ball(0.03, tip.x, tip.y, tip.z)]),
  };
}

function wizard(): PieceShape {
  const { felt, ribbon } = hat(0.2, 0.42, 0.03, 0.96);
  const beard = new ConeGeometry(0.095, 0.34, 14).rotateX(Math.PI).scale(0.8, 1, 1).translate(0.115, 0.74, 0);
  return {
    body: join([robe(0.32, 0.17, 0.82), ball(0.1, 0.01, 0.9, 0), sleeve(new Vector3(0, 0.74, 0.13), new Vector3(0.18, 0.62, 0.19)), sleeve(new Vector3(0, 0.74, -0.13), new Vector3(0.17, 0.56, -0.1)), ...felt]),
    trim: join([
      band(0.28, 0.155, 0.018),
      band(0.118, 0.5, 0.016),
      ribbon,
      beard,
      stick(new Vector3(0.2, 0.16, 0.2), new Vector3(0.2, 1.08, 0.2), 0.016),
      new TorusGeometry(0.055, 0.013, 6, 16, Math.PI * 1.5).rotateZ(-0.8).translate(0.2, 1.13, 0.2),
    ]),
    light: join([ball(0.036, 0.2, 1.13, 0.2)]),
  };
}

/** Thin twigs tied to the end of a broomstick. */
function broom(foot: Vector3, top: Vector3): BufferGeometry[] {
  const along = top.clone().sub(foot).normalize();
  const bound = foot.clone().addScaledVector(along, 0.3);
  return [
    stick(bound, top, 0.016),
    taper(new CatmullRomCurve3([bound, foot.clone().addScaledVector(along, 0.14), foot]), (t) => 0.02 + 0.055 * Math.sin(t * 2.3), 8, 9),
  ];
}

function witch(): PieceShape {
  const { felt, ribbon } = hat(0.31, 0.48, 0.13, 1.17);
  const hair = new SphereGeometry(0.135, 18, 12).scale(0.9, 1.35, 1).translate(-0.05, 1.04, 0);
  const gown = foot(0.37);
  gown.bezierCurveTo(0.2, 0.46, 0.08, 0.58, 0.085, 0.72);
  gown.bezierCurveTo(0.1, 0.82, 0.19, 0.88, 0.17, 0.95);
  gown.quadraticCurveTo(0.12, 1.0, 0.001, 1.01);
  const palm = new Vector3(0.27, 0.92, -0.16);
  return {
    body: join([lathe(gown), ball(0.1, 0.02, 1.09, 0), stick(new Vector3(0.1, 0.88, -0.09), palm, 0.036, 0.024), ...felt]),
    trim: join([
      band(0.326, 0.155, 0.02),
      band(0.09, 0.72, 0.016),
      ribbon,
      hair,
      ...broom(new Vector3(0.14, 0.16, 0.29), new Vector3(0.1, 1.2, 0.2)),
    ]),
    light: join([ball(0.055, palm.x + 0.02, palm.y + 0.075, palm.z - 0.01)]),
  };
}

/** A five-pointed star with some depth. */
function star(radius: number): BufferGeometry {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? radius * 0.45 : radius;
    if (i) shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    else shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  shape.closePath();
  return new ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: false }).translate(0, 0, -0.0175);
}

function sorcerer(): PieceShape {
  const cloak = robe(0.38, 0.235, 1.12);
  const collar = new CylinderGeometry(0.21, 0.13, 0.2, 24, 1, true, Math.PI * 0.62, Math.PI * 1.76).translate(0, 1.18, 0);
  const points: BufferGeometry[] = [band(0.128, 1.4, 0.022)];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    points.push(new ConeGeometry(0.034, 0.17, 8).translate(Math.cos(a) * 0.132, 1.48, Math.sin(a) * 0.132));
  }
  const peak = new ConeGeometry(0.112, 0.34, 20).translate(0, 1.56, 0);
  const beard = new ConeGeometry(0.11, 0.42, 14).rotateX(Math.PI).scale(0.8, 1, 1).translate(0.15, 1.05, 0);
  // Two crossed stars read as one from every side.
  const crown = [star(0.085).translate(0, 1.775, 0), star(0.085).rotateY(Math.PI / 2).translate(0, 1.775, 0)];
  return {
    body: join([cloak, ball(0.115, 0.01, 1.27, 0), peak, sleeve(new Vector3(0, 1.0, 0.18), new Vector3(0.23, 0.82, 0.22)), sleeve(new Vector3(0, 1.0, -0.18), new Vector3(0.21, 0.76, -0.13))]),
    trim: join([
      band(0.334, 0.155, 0.02),
      band(0.162, 0.68, 0.02),
      collar,
      beard,
      ...points,
      stick(new Vector3(0.25, 0.16, 0.23), new Vector3(0.25, 1.3, 0.23), 0.019),
    ]),
    light: join([...crown, ball(0.055, 0.25, 1.35, 0.23)]),
  };
}

function tower(): PieceShape {
  const wall = foot(0.34);
  wall.bezierCurveTo(0.2, 0.36, 0.185, 0.5, 0.185, 0.66);
  wall.lineTo(0.25, 0.72);
  wall.lineTo(0.25, 0.78);
  wall.lineTo(0.001, 0.79);
  const roof = new ConeGeometry(0.29, 0.3, 24).translate(0, 0.92, 0);
  const turret = [
    new CylinderGeometry(0.075, 0.05, 0.24, 14).translate(0.2, 0.56, 0.12),
    new ConeGeometry(0.02, 0.1, 10).rotateX(Math.PI).translate(0.2, 0.4, 0.12),
  ];
  const windows: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    for (const [y, r] of [[0.5, 0.186], [0.75, 0.25]] as const) {
      windows.push(new BoxGeometry(0.014, y > 0.6 ? 0.035 : 0.09, 0.04).rotateY(-a).translate(Math.cos(a) * r, y, Math.sin(a) * r));
    }
  }
  return {
    body: join([lathe(wall), ...turret]),
    trim: join([band(0.3, 0.155, 0.018), roof, new ConeGeometry(0.1, 0.17, 14).translate(0.2, 0.76, 0.12), ball(0.03, 0, 1.075, 0)]),
    light: join(windows),
  };
}

/** A bat-like wing: a leading bone, and a skin scalloped between three fingers. */
export function wing(): BufferGeometry {
  const skin = new Shape();
  skin.moveTo(0, 0);
  skin.quadraticCurveTo(0.12, 0.2, 0.3, 0.2);
  skin.quadraticCurveTo(0.44, 0.17, 0.52, 0.03);
  skin.quadraticCurveTo(0.4, 0.04, 0.38, -0.1);
  skin.quadraticCurveTo(0.27, -0.02, 0.23, -0.17);
  skin.quadraticCurveTo(0.13, -0.08, 0.07, -0.17);
  skin.quadraticCurveTo(0.05, -0.08, 0, 0);
  const sheet = new ExtrudeGeometry(skin, { depth: 0.012, bevelEnabled: false, curveSegments: 6 });
  const bone = (x: number, y: number): BufferGeometry =>
    stick(new Vector3(0.3, 0.2, 0.006), new Vector3(x, y, 0.006), 0.015, 0.006);
  const arm = taper(
    new CatmullRomCurve3([new Vector3(0, 0, 0.006), new Vector3(0.14, 0.15, 0.006), new Vector3(0.3, 0.2, 0.006)]),
    (t) => 0.024 - 0.008 * t,
    8,
    8,
  );
  // Drawn flat; laid down so that x points outward (z) and y points forward (x).
  const lay = new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0));
  return join([sheet, arm, bone(0.51, 0.04), bone(0.38, -0.09), bone(0.23, -0.16)]).applyMatrix4(lay);
}

function dragon(): PieceShape {
  const base = foot(0.34);
  base.lineTo(0.2, 0.33);
  base.lineTo(0.001, 0.34);
  const spine = new CatmullRomCurve3([
    new Vector3(-0.08, 0.42, 0),
    new Vector3(-0.1, 0.62, 0),
    new Vector3(-0.04, 0.8, 0),
    new Vector3(-0.07, 0.96, 0),
    new Vector3(0.03, 1.09, 0),
    new Vector3(0.12, 1.08, 0),
  ]);
  const neck = taper(spine, (t) => 0.165 - 0.105 * Math.min(1, t * 1.25), 28, 14);
  const tail = taper(
    new CatmullRomCurve3(
      Array.from({ length: 9 }, (_, i) => {
        const a = Math.PI + (i / 8) * 4.1;
        return new Vector3(Math.cos(a) * 0.25, 0.37 - i * 0.012, Math.sin(a) * 0.25);
      }),
    ),
    (t) => 0.062 * (1 - t) + 0.008,
    30,
    9,
  );
  const body: BufferGeometry[] = [
    lathe(base),
    neck,
    tail,
    new SphereGeometry(0.17, 18, 12).scale(1.05, 1.15, 0.95).translate(-0.05, 0.5, 0),
    // Head, snout and jaw.
    new SphereGeometry(0.085, 18, 12).scale(1.15, 0.9, 0.95).translate(0.13, 1.1, 0),
    new SphereGeometry(0.056, 16, 10).scale(1.7, 0.72, 0.95).translate(0.235, 1.085, 0),
    new SphereGeometry(0.042, 14, 8).scale(1.7, 0.5, 0.9).translate(0.215, 1.03, 0),
  ];
  const trim: BufferGeometry[] = [band(0.3, 0.155, 0.018)];
  for (const side of [-1, 1]) {
    body.push(new SphereGeometry(0.075, 14, 10).scale(1, 1.35, 0.7).translate(0.04, 0.43, side * 0.13));
    body.push(new SphereGeometry(0.04, 12, 8).scale(1.7, 0.7, 1).translate(0.13, 0.355, side * 0.13));
    trim.push(new ConeGeometry(0.024, 0.2, 9).rotateZ(1.05).rotateY(side * 0.35).translate(0.035, 1.19, side * 0.058));
    body.push(ball(0.017, 0.31, 1.108, side * 0.024));
  }
  // Spikes run down the back of the neck.
  for (let i = 0; i < 7; i++) {
    const t = 0.18 + i * 0.105;
    const at = spine.getPointAt(t);
    const out = spine.getTangentAt(t).cross(new Vector3(0, 0, -1)).normalize();
    const reach = 0.165 - 0.105 * Math.min(1, t * 1.25);
    const angle = Math.atan2(out.y, out.x) - Math.PI / 2;
    trim.push(new ConeGeometry(0.026, 0.09, 6).rotateZ(angle).translate(at.x + out.x * (reach + 0.02), at.y + out.y * (reach + 0.02), 0));
  }
  return {
    body: join(body),
    trim: join(trim),
    light: join([-1, 1].map((side) => ball(0.021, 0.185, 1.128, side * 0.064))),
    wing: { geometry: wing(), at: new Vector3(-0.1, 0.66, 0.08) },
  };
}

export const ENCHANTED: Record<PieceSymbol, () => PieceShape> = {
  p: apprentice,
  n: dragon,
  b: wizard,
  r: tower,
  q: witch,
  k: sorcerer,
};
