import {
  type BufferGeometry,
  type Curve,
  LatheGeometry,
  Path,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** The parts of a piece, split by material. */
export interface PieceShape {
  body: BufferGeometry;
  trim: BufferGeometry;
  /** Parts that shine by themselves. */
  light?: BufferGeometry;
  /** One wing, hinged at its origin and spreading along +z. Its twin is mirrored. */
  wing?: { geometry: BufferGeometry; at: Vector3 };
}

export const SEGMENTS = 32;

/** Joins parts into one mesh that shares vertices, which keeps phones fast. */
export function join(parts: BufferGeometry[]): BufferGeometry {
  const plain = parts.map((part) => {
    const copy = part.index ? part.toNonIndexed() : part;
    // Pieces have no texture, and seams in unused UVs would block sharing.
    copy.deleteAttribute('uv');
    return copy;
  });
  return mergeVertices(mergeGeometries(plain), 1e-4);
}

/** Shares every vertex and shades the result evenly, for shapes bent after they were built. */
export function smooth(geometry: BufferGeometry): BufferGeometry {
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const shared = mergeVertices(geometry, 1e-4);
  shared.computeVertexNormals();
  return shared.toNonIndexed();
}

export function lathe(path: Path, segments = SEGMENTS): LatheGeometry {
  return new LatheGeometry(path.getPoints(8), segments);
}

/** The stepped foot every piece shares, ending at (`r` * 0.62, 0.3). */
export function foot(r: number): Path {
  const path = new Path();
  path.moveTo(0.001, 0);
  path.lineTo(r * 0.97, 0);
  path.quadraticCurveTo(r * 1.02, 0.02, r, 0.06);
  path.quadraticCurveTo(r * 1.0, 0.13, r * 0.88, 0.14);
  path.lineTo(r * 0.86, 0.17);
  path.quadraticCurveTo(r * 0.84, 0.25, r * 0.62, 0.3);
  return path;
}

/** Brass band around the foot. */
export function band(r: number, y: number, tube: number): BufferGeometry {
  return new TorusGeometry(r, tube, 6, SEGMENTS).rotateX(Math.PI / 2).translate(0, y, 0);
}

/** A tube along a curve whose radius changes from start to end. */
export function taper(curve: Curve<Vector3>, radius: (t: number) => number, segments = 24, sides = 12): BufferGeometry {
  const tube = new TubeGeometry(curve, segments, 1, sides);
  const { position } = tube.attributes;
  const vertex = new Vector3();
  for (let ring = 0; ring <= segments; ring++) {
    const t = ring / segments;
    const centre = curve.getPointAt(t);
    for (let side = 0; side <= sides; side++) {
      const i = ring * (sides + 1) + side;
      vertex.fromBufferAttribute(position, i).sub(centre).multiplyScalar(radius(t)).add(centre);
      position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
  }
  tube.computeVertexNormals();
  return tube;
}
