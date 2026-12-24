import { type BufferGeometry, Color, Float32BufferAttribute, type Group, MathUtils, Vector3 } from 'three';
import type { Wisps } from './wisps';

/** Something that circles the table. Bodies point along +x. */
export interface Flyer {
  readonly body: Group;
  readonly radius: number;
  readonly height: number;
  /** Radians a second. Negative flies the other way round. */
  readonly speed: number;
  /** Poses the body for a moment in time. */
  pose(time: number): void;
  /** Releases fire or sparks. Runs after the body has been placed. */
  breathe(time: number, dt: number, wisps: Wisps): void;
}

/** Eased progress from 0 to 1 between two moments. */
export const ramp = (time: number, from: number, to: number): number => MathUtils.smoothstep(time, from, to);

/** Rises to 1 and falls back to 0: up from `a` to `b`, down from `c` to `d`. */
export const swell = (time: number, a: number, b: number, c: number, d: number): number =>
  ramp(time, a, b) * (1 - ramp(time, c, d));

/** Time within a cycle, always positive. */
export const within = (time: number, period: number): number => MathUtils.euclideanModulo(time, period);

/** Colours a shape point by point, so many colours can share one mesh. */
export function paint<T extends BufferGeometry>(geometry: T, color: number | ((at: Vector3, normal: Vector3) => number)): T {
  const { position, normal } = geometry.attributes;
  const tint = new Color();
  const at = new Vector3();
  const out = new Vector3();
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const hex = typeof color === 'number' ? color : color(at.fromBufferAttribute(position, i), out.fromBufferAttribute(normal, i));
    colors.push(...tint.set(hex).toArray());
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

/** A sheet through points given by `at(u, v)`, both running from 0 to 1. */
export function sheetPoints(columns: number, rows: number, at: (u: number, v: number, out: Vector3) => void, into: { setXYZ: (i: number, x: number, y: number, z: number) => unknown }): void {
  const point = new Vector3();
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      at(column / columns, row / rows, point);
      into.setXYZ(row * (columns + 1) + column, point.x, point.y, point.z);
    }
  }
}
