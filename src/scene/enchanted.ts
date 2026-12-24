import type { PieceSymbol } from 'chess.js';
import {
  BoxGeometry,
  type BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  MathUtils,
  Matrix4,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { type PieceShape, band, foot, join, lathe, smooth, taper } from './shapes';

/**
 * The witchcraft set: cauldrons, wizards, witches, a sorcerer king, towers and
 * dragons. Each has an outline of its own: a pot, a slim hat, a wide brim, a
 * crown, a roof and wings. Every piece is as tall as its classic counterpart, so
 * taps and cameras work the same in both styles.
 */

const ball = (radius: number, x: number, y: number, z: number): BufferGeometry =>
  new SphereGeometry(radius, 18, 12).translate(x, y, z);

/** A straight stick between two points. */
export function stick(from: Vector3, to: Vector3, radius: number, end = radius): BufferGeometry {
  return taper(new CatmullRomCurve3([from, to]), (t) => radius + (end - radius) * t, 2, 8);
}

/** Presses pleats into cloth between two heights. They fade out at both ends. */
function pleat(cloth: BufferGeometry, count: number, depth: number, low: number, high: number): BufferGeometry {
  const { position } = cloth.attributes;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    if (y <= low || y >= high) continue;
    const press = 1 + depth * Math.sin(((y - low) / (high - low)) * Math.PI) * Math.cos(Math.atan2(z, x) * count);
    position.setX(i, x * press);
    position.setZ(i, z * press);
  }
  return smooth(cloth);
}

/** A robe that falls in pleats from the shoulders to the foot of the piece. */
function robe(r: number, shoulder: number, height: number): BufferGeometry {
  const path = foot(r);
  // Narrow at the belt, wide at the hem and the shoulders.
  path.bezierCurveTo(r * 0.5, height * 0.42, shoulder * 0.62, height * 0.52, shoulder * 0.66, height * 0.62);
  path.bezierCurveTo(shoulder * 0.7, height * 0.72, shoulder * 1.02, height * 0.8, shoulder, height * 0.9);
  path.quadraticCurveTo(shoulder * 0.95, height * 0.98, 0.001, height);
  return pleat(lathe(path, 48), 9, 0.13, 0.2, height * 0.62);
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

/** A bubbling cauldron. Low and round, so nobody takes a pawn for a wizard. */
function cauldron(): PieceShape {
  const pot = foot(0.29);
  pot.lineTo(0.13, 0.31);
  pot.bezierCurveTo(0.33, 0.35, 0.31, 0.6, 0.215, 0.665);
  pot.quadraticCurveTo(0.2, 0.69, 0.25, 0.715);
  pot.quadraticCurveTo(0.268, 0.745, 0.24, 0.755);
  pot.lineTo(0.205, 0.75);
  pot.lineTo(0.195, 0.7);
  pot.lineTo(0.001, 0.7);
  const claws = [0, 1, 2].map((i) =>
    new ConeGeometry(0.045, 0.15, 10).rotateX(Math.PI).translate(0.19, 0.34, 0).rotateY((i / 3) * Math.PI * 2 + 0.5),
  );
  const handles = [1, -1].map((side) => new TorusGeometry(0.062, 0.014, 6, 16).rotateY(Math.PI / 2).rotateZ(side * 0.25).translate(side * 0.285, 0.56, 0));
  const brew = new SphereGeometry(0.2, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.16, 1).translate(0, 0.715, 0);
  return {
    body: join([lathe(pot, 40), ...claws]),
    trim: join([
      band(0.255, 0.155, 0.017),
      band(0.248, 0.735, 0.016),
      ...handles,
      stick(new Vector3(-0.05, 0.7, 0.04), new Vector3(-0.2, 0.96, 0.1), 0.017),
      ball(0.028, -0.2, 0.96, 0.1),
    ]),
    light: join([brew, ball(0.062, 0.07, 0.77, 0.05), ball(0.042, 0.0, 0.79, -0.08), ball(0.03, 0.12, 0.84, -0.03), ball(0.021, 0.04, 0.9, 0.02)]),
  };
}

/** A crescent moon that opens upwards, drawn in the plane both players see. */
function sickle(radius: number, at: Vector3): BufferGeometry {
  const arc = new CatmullRomCurve3(
    Array.from({ length: 13 }, (_, i) => {
      const angle = MathUtils.lerp(0.72, 2.28, i / 12) * Math.PI;
      return new Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0).add(at);
    }),
  );
  return taper(arc, (t) => 0.004 + radius * 0.3 * Math.sin(t * Math.PI), 24, 8);
}

/** A face with a nose, looking along +x. */
function face(radius: number, y: number, nose: number): BufferGeometry[] {
  return [
    ball(radius, 0.01, y, 0),
    new ConeGeometry(radius * 0.24, nose, 8).rotateZ(-Math.PI / 2 - 0.35).translate(radius + nose * 0.3, y - 0.005, 0),
  ];
}

/** A beard that widens over the chest and ends in a point. */
function beard(top: Vector3, length: number, width: number): BufferGeometry {
  const curve = new CatmullRomCurve3([
    top,
    top.clone().add(new Vector3(0.055, -length * 0.35, 0)),
    top.clone().add(new Vector3(0.06, -length * 0.7, 0)),
    top.clone().add(new Vector3(0.1, -length, 0)),
  ]);
  return taper(curve, (t) => 0.006 + width * Math.sin(Math.min(1, 0.32 + t * 0.75) * Math.PI) ** 0.8, 16, 10);
}

function wizard(): PieceShape {
  const { felt, ribbon } = hat(0.17, 0.46, 0.02, 0.95);
  const palm = new Vector3(0.21, 0.64, -0.12);
  const pages = [-1, 1].map((side) =>
    new BoxGeometry(0.15, 0.014, 0.095).rotateX(side * -0.32).translate(palm.x + 0.05, palm.y + 0.045, palm.z + side * 0.046),
  );
  const cover = new BoxGeometry(0.17, 0.014, 0.2).translate(palm.x + 0.05, palm.y + 0.018, palm.z);
  const moon = new Vector3(0.2, 1.2, 0.2);
  return {
    body: join([
      robe(0.32, 0.17, 0.82),
      ...face(0.095, 0.9, 0.085),
      sleeve(new Vector3(0, 0.74, 0.13), new Vector3(0.18, 0.64, 0.19)),
      sleeve(new Vector3(0, 0.74, -0.13), palm),
      cover,
      ...felt,
    ]),
    trim: join([
      band(0.28, 0.155, 0.018),
      band(0.118, 0.5, 0.016),
      ribbon,
      beard(new Vector3(0.075, 0.87, 0), 0.42, 0.07),
      ...pages,
      stick(new Vector3(0.2, 0.16, 0.2), new Vector3(0.2, 1.09, 0.2), 0.017),
      sickle(0.095, moon),
    ]),
    light: join([ball(0.038, moon.x, moon.y, moon.z), star(0.045).translate(0, 1.14, 0.088), star(0.045).translate(0, 1.14, -0.088)]),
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
  const { felt, ribbon } = hat(0.33, 0.46, 0.2, 1.17);
  const gown = foot(0.37);
  gown.bezierCurveTo(0.2, 0.46, 0.08, 0.58, 0.08, 0.72);
  gown.bezierCurveTo(0.1, 0.82, 0.18, 0.86, 0.16, 0.93);
  gown.quadraticCurveTo(0.1, 1.0, 0.001, 1.01);
  const palm = new Vector3(0.29, 0.93, -0.16);
  // Long hair falls down the back in three locks.
  const locks = [-1, 0, 1].map((side) =>
    taper(
      new CatmullRomCurve3([
        new Vector3(-0.03, 1.16, side * 0.06),
        new Vector3(-0.12, 1.02, side * 0.09),
        new Vector3(-0.15, 0.84, side * 0.1),
        new Vector3(-0.21, 0.66 + Math.abs(side) * 0.06, side * 0.12),
      ]),
      (t) => 0.012 + 0.058 * Math.sin(Math.min(1, 0.25 + t * 0.78) * Math.PI),
      14,
      9,
    ),
  );
  const fingers = [-1, 0, 1].map((i) => stick(palm, palm.clone().add(new Vector3(0.03 + 0.02 * Math.abs(i), 0.05, i * 0.045)), 0.012, 0.006));
  return {
    body: join([
      pleat(lathe(gown, 48), 10, 0.14, 0.2, 0.7),
      ...face(0.092, 1.09, 0.11),
      new ConeGeometry(0.022, 0.07, 8).rotateZ(-2.3).translate(0.09, 1.02, 0),
      stick(new Vector3(0.08, 0.88, -0.09), palm, 0.04, 0.022),
      ...fingers,
      sleeve(new Vector3(0, 0.89, 0.1), new Vector3(0.1, 0.72, 0.23)),
      ...felt,
    ]),
    trim: join([
      band(0.326, 0.155, 0.02),
      band(0.092, 0.7, 0.02),
      ribbon,
      new BoxGeometry(0.02, 0.07, 0.075).translate(0.19, 1.215, 0),
      ...locks,
      ...broom(new Vector3(0.16, 0.16, 0.31), new Vector3(0.08, 1.12, 0.21)),
    ]),
    light: join([ball(0.075, palm.x + 0.045, palm.y + 0.115, palm.z)]),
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

/** A broad king under an open crown. The only figure without a hat. */
function sorcerer(): PieceShape {
  const collar = new CylinderGeometry(0.25, 0.14, 0.24, 28, 1, true, Math.PI * 0.66, Math.PI * 1.68).translate(0, 1.19, 0);
  const crown: BufferGeometry[] = [band(0.15, 1.4, 0.026), band(0.158, 1.47, 0.014)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const tall = i % 2 ? 0.14 : 0.24;
    crown.push(new ConeGeometry(0.042, tall, 4).translate(x * 0.16, 1.46 + tall / 2, z * 0.16));
    if (i % 2 === 0) crown.push(ball(0.02, x * 0.16, 1.71, z * 0.16));
  }
  const jewels = [0, 1, 2, 3].map((i) => ball(0.022, 0.18, 1.435, 0).rotateY((i / 4) * Math.PI * 2));
  const shoulders = [-1, 1].flatMap((side) => [
    new SphereGeometry(0.105, 16, 10).scale(1.05, 0.62, 1).translate(0, 1.04, side * 0.19),
    new ConeGeometry(0.03, 0.12, 8).rotateX(side * 0.9).translate(0, 1.12, side * 0.25),
  ]);
  const head = new Vector3(0.25, 1.38, 0.25);
  // Two crossed stars read as one from every side.
  const stars = [star(0.1).translate(0, 1.76, 0), star(0.1).rotateY(Math.PI / 2).translate(0, 1.76, 0)];
  return {
    body: join([
      robe(0.38, 0.235, 1.12),
      ...face(0.115, 1.27, 0.09),
      new SphereGeometry(0.145, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 1).translate(0, 1.4, 0),
      ...shoulders,
      sleeve(new Vector3(0, 1.0, 0.18), new Vector3(0.23, 0.82, 0.24)),
      sleeve(new Vector3(0, 1.0, -0.18), new Vector3(0.21, 0.76, -0.13)),
    ]),
    trim: join([
      band(0.334, 0.155, 0.02),
      band(0.162, 0.68, 0.024),
      collar,
      beard(new Vector3(0.1, 1.24, 0), 0.46, 0.085),
      ...crown,
      stick(new Vector3(0.25, 0.16, 0.25), new Vector3(0.25, 1.3, 0.25), 0.021),
      ...[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const out = new Vector3(Math.cos(a), 0, Math.sin(a));
        return taper(
          new CatmullRomCurve3([
            new Vector3(0.25, 1.27, 0.25),
            head.clone().addScaledVector(out, 0.075).setY(1.35),
            head.clone().addScaledVector(out, 0.05).setY(1.46),
          ]),
          (t) => 0.014 - 0.009 * t,
          8,
          6,
        );
      }),
    ]),
    light: join([...stars, ...jewels, ball(0.052, head.x, head.y, head.z)]),
  };
}

/** A stone tower with a battlement, a tiled roof and a lit door. */
function tower(): PieceShape {
  const wall = foot(0.34);
  wall.bezierCurveTo(0.215, 0.34, 0.2, 0.5, 0.195, 0.64);
  wall.lineTo(0.265, 0.71);
  wall.lineTo(0.265, 0.77);
  wall.lineTo(0.001, 0.78);
  const body: BufferGeometry[] = [lathe(wall)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    body.push(new BoxGeometry(0.05, 0.075, 0.105).rotateY(-a).translate(Math.cos(a) * 0.245, 0.8, Math.sin(a) * 0.245));
  }
  // Single stones stand out of the wall, each course shifted by half a stone.
  for (let i = 0; i < 18; i++) {
    const course = i % 3;
    const a = (Math.floor(i / 3) / 6 + course / 12) * Math.PI * 2 + 0.2;
    const r = 0.207 - course * 0.004;
    body.push(new BoxGeometry(0.022, 0.05, 0.085).rotateY(-a).translate(Math.cos(a) * r, 0.37 + course * 0.115, Math.sin(a) * r));
  }
  const side = new Vector3(0.17, 0, 0.17);
  body.push(
    new CylinderGeometry(0.08, 0.055, 0.26, 14).translate(side.x, 0.56, side.z),
    new ConeGeometry(0.055, 0.1, 12).rotateX(Math.PI).translate(side.x, 0.38, side.z),
  );
  const tiles = [0, 1, 2].map((i) => new ConeGeometry(0.235 - i * 0.07, 0.17, 20).translate(0, 0.865 + i * 0.075, 0));
  const lights: BufferGeometry[] = [];
  for (const z of [1, -1]) {
    // One lit door for each player.
    lights.push(
      new BoxGeometry(0.085, 0.12, 0.02).translate(-0.02, 0.38, z * 0.212),
      new CylinderGeometry(0.0425, 0.0425, 0.02, 14).rotateX(Math.PI / 2).translate(-0.02, 0.44, z * 0.212),
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    lights.push(new BoxGeometry(0.02, 0.085, 0.034).rotateY(-a).translate(Math.cos(a) * 0.196, 0.575, Math.sin(a) * 0.196));
  }
  lights.push(ball(0.032, 0, 1.095, 0));
  return {
    body: join(body),
    trim: join([
      band(0.3, 0.155, 0.018),
      band(0.262, 0.74, 0.012),
      ...tiles,
      new ConeGeometry(0.108, 0.2, 14).translate(side.x, 0.79, side.z),
    ]),
    light: join(lights),
  };
}

/** A bat-like wing: a leading bone, and a skin scalloped between three fingers. */
function wing(): BufferGeometry {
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
  // Plates run down the throat and the belly.
  for (let i = 0; i < 9; i++) {
    const t = 0.06 + i * 0.085;
    const at = spine.getPointAt(t);
    const reach = 0.165 - 0.105 * Math.min(1, t * 1.25);
    trim.push(new SphereGeometry(reach * 0.8, 12, 6).scale(0.4, 0.3, 0.9).translate(at.x + reach * 0.85, at.y - 0.02, 0));
  }
  // Fangs.
  for (const side of [-1, 1]) trim.push(new ConeGeometry(0.009, 0.04, 6).rotateX(Math.PI).translate(0.29, 1.052, side * 0.03));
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
  p: cauldron,
  n: dragon,
  b: wizard,
  r: tower,
  q: witch,
  k: sorcerer,
};
