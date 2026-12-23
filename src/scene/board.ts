import {
  BoxGeometry,
  type BufferGeometry,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShadowMaterial,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Square } from 'chess.js';
import { coordinates, glow, marble } from './textures';

const FRAME = 9;

/** Centre of a square on the board surface. White sits at positive z. */
export function squarePosition(square: Square): Vector3 {
  return new Vector3(square.charCodeAt(0) - 97 - 3.5, 0, 4.5 - Number(square[1]));
}

/** Marble squares set into a brass grid, inside a dark stone frame. */
export function createBoard(): Group {
  const board = new Group();
  const tiles: Record<'light' | 'dark', BufferGeometry[]> = { light: [], dark: [] };
  for (let file = 0; file < 8; file++) {
    for (let rank = 0; rank < 8; rank++) {
      const tile = new BoxGeometry(0.965, 0.12, 0.965);
      // Give every tile its own patch of the marble.
      const uv = tile.attributes.uv;
      const du = (file * 0.37 + rank * 0.61) % 1;
      const dv = (file * 0.53 + rank * 0.29) % 1;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.3 + du, uv.getY(i) * 0.3 + dv);
      tile.translate(file - 3.5, -0.06, 3.5 - rank);
      tiles[(file + rank) % 2 ? 'light' : 'dark'].push(tile);
    }
  }
  const light = new MeshPhysicalMaterial({
    map: marble({ base: [236, 226, 204], shade: [206, 190, 160], vein: [150, 124, 88], veins: 0.4, seed: 7 }),
    roughness: 0.24,
    clearcoat: 0.5,
    clearcoatRoughness: 0.15,
  });
  const dark = new MeshPhysicalMaterial({
    map: marble({ base: [58, 118, 94], shade: [24, 66, 52], vein: [170, 206, 178], veins: 0.26, seed: 23 }),
    roughness: 0.2,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
  });
  for (const [geometry, material] of [
    [mergeGeometries(tiles.light), light],
    [mergeGeometries(tiles.dark), dark],
  ] as const) {
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    board.add(mesh);
  }

  const brass = new MeshStandardMaterial({ color: 0xc8954a, metalness: 1, roughness: 0.32 });
  const inlay = new Mesh(new BoxGeometry(8.12, 0.12, 8.12), brass);
  inlay.position.y = -0.068;
  inlay.receiveShadow = true;

  const stone = new MeshPhysicalMaterial({ color: 0x15221d, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 });
  const frame = new Mesh(new RoundedBoxGeometry(FRAME, 0.5, FRAME, 4, 0.1), stone);
  frame.position.y = -0.27;
  frame.castShadow = frame.receiveShadow = true;
  const rim = new Mesh(new RoundedBoxGeometry(FRAME + 0.06, 0.05, FRAME + 0.06, 3, 0.02), brass);
  rim.position.y = -0.3;

  const labels = new Mesh(
    new PlaneGeometry(FRAME, FRAME),
    new MeshBasicMaterial({ map: coordinates(FRAME, 4.25, '#c9a468'), transparent: true, depthWrite: false }),
  );
  labels.rotation.x = -Math.PI / 2;
  labels.position.y = -0.016;
  board.add(inlay, frame, rim, labels);

  const pool = new Mesh(
    new CircleGeometry(13, 64),
    new MeshBasicMaterial({ map: glow(256), color: 0x2f6a55, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = -0.54;
  pool.renderOrder = -2;
  const shadow = new Mesh(new CircleGeometry(16, 48), new ShadowMaterial({ opacity: 0.5 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.53;
  shadow.receiveShadow = true;
  shadow.renderOrder = -1;
  board.add(pool, shadow);
  return board;
}
