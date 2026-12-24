import {
  AdditiveBlending,
  CatmullRomCurve3,
  CircleGeometry,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  type Scene,
  TubeGeometry,
  Vector3,
} from 'three';
import type { Color, Square } from 'chess.js';
import type { Target } from '../game/match';
import { type Animator, easeBack } from './animator';
import { squarePosition } from './board';
import type { Style } from './style';
import { glow } from './textures';

const GOLD = 0xffcf6b;
const RED = 0xff5a3c;
const AMBER = 0xff9a3d;

const flat = (color: number, opacity: number): MeshBasicMaterial =>
  new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });

/** Everything drawn on the squares: targets, last move, check and hints. */
export class Markers {
  private readonly targets = new Group();
  private readonly hint = new Group();
  private readonly selected: Mesh;
  private readonly check: Mesh;
  private readonly last: [Mesh, Mesh];
  /** A lit bar along the edge of the board, on the side that has to move. */
  private readonly turn = new Group();
  private readonly animator: Animator;
  private readonly glowMap = glow(128);

  private readonly dot = new CircleGeometry(0.19, 32).rotateX(-Math.PI / 2);
  private readonly triangle = new CircleGeometry(0.26, 3, Math.PI / 2).rotateX(-Math.PI / 2);
  private readonly ring = new RingGeometry(0.37, 0.46, 48).rotateX(-Math.PI / 2);
  private readonly plate = new PlaneGeometry(0.965, 0.965).rotateX(-Math.PI / 2);
  private readonly halo = new PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
  private readonly bar = new PlaneGeometry(0.36, 0.07).rotateX(-Math.PI / 2);

  constructor(scene: Scene, animator: Animator) {
    this.animator = animator;
    this.last = [new Mesh(this.plate, flat(GOLD, 0.26)), new Mesh(this.plate, flat(GOLD, 0.4))];
    this.selected = new Mesh(this.halo, this.glowing(GOLD, 0.95));
    this.check = new Mesh(this.halo, this.glowing(RED, 1));
    for (const mesh of [...this.last, this.selected, this.check]) {
      mesh.visible = false;
      scene.add(mesh);
    }
    const light = new Mesh(new PlaneGeometry(8.3, 0.07).rotateX(-Math.PI / 2), flat(GOLD, 1));
    const shine = new Mesh(new PlaneGeometry(11, 1.5).rotateX(-Math.PI / 2), this.glowing(GOLD, 0.8));
    shine.position.y = 0.002;
    this.turn.add(light, shine);
    this.turn.visible = false;
    scene.add(this.targets, this.hint, this.turn);
  }

  private glowing(color: number, opacity: number): MeshBasicMaterial {
    const material = flat(color, opacity);
    material.map = this.glowMap;
    material.blending = AdditiveBlending;
    return material;
  }

  get checking(): boolean {
    return this.check.visible;
  }

  /** Colours the last move so that it stands out on either board. */
  setStyle(style: Style): void {
    for (const mesh of this.last) (mesh.material as MeshBasicMaterial).color.setHex(style === 'magic' ? 0x7fe6ff : GOLD);
  }

  /** Lights the edge nearest to the side whose turn it is. */
  setTurn(color: Color | null): void {
    this.turn.visible = color !== null;
    this.turn.position.set(0, 0.004, color === 'w' ? 4.44 : -4.44);
  }

  /** Reveals targets outward from the piece, nearest first, and crosses out guarded squares. */
  showTargets(from: Square, targets: readonly Target[], guarded: readonly Square[]): void {
    this.clearTargets();
    const origin = squarePosition(from);
    this.selected.position.copy(origin).setY(0.012);
    this.selected.visible = true;
    for (const square of guarded) this.reveal(this.cross(), origin, squarePosition(square));
    for (const target of targets) {
      const at = squarePosition(target.to);
      const capture = target.kind === 'capture';
      const color = capture ? RED : target.risky ? AMBER : GOLD;
      const shape = capture ? this.ring : target.risky ? this.triangle : this.dot;
      const mark = new Group();
      const halo = new Mesh(this.halo, this.glowing(color, capture ? 0.5 : 0.3));
      halo.scale.setScalar(capture ? 1 : 0.6);
      mark.add(halo, new Mesh(shape, flat(color, 0.95)));
      if (capture && target.risky) mark.add(this.cornerWarning());
      this.reveal(mark, origin, at);
    }
  }

  /** Pops a mark up on its square, later the farther it is from the piece. */
  private reveal(mark: Group, origin: Vector3, at: Vector3): void {
    mark.position.copy(at).setY(0.016);
    mark.scale.setScalar(0.001);
    this.targets.add(mark);
    const delay = origin.distanceTo(at) * 0.035;
    void this.animator.run(0.24, (t) => mark.scale.setScalar(Math.max(0.001, t)), easeBack, delay);
  }

  /** A square the king may not enter. */
  private cross(): Group {
    const mark = new Group();
    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      const bar = new Mesh(this.bar, flat(RED, 0.95));
      bar.rotation.y = angle;
      mark.add(bar);
    }
    return mark;
  }

  /** Small triangle beside a capture ring when the capture loses material. */
  private cornerWarning(): Mesh {
    const warning = new Mesh(this.triangle, flat(AMBER, 1));
    warning.scale.setScalar(0.6);
    warning.position.set(0.34, 0.002, 0.34);
    return warning;
  }

  clearTargets(): void {
    this.selected.visible = false;
    for (const mark of this.targets.children) {
      for (const mesh of mark.children) ((mesh as Mesh).material as MeshBasicMaterial).dispose();
    }
    this.targets.clear();
  }

  setLast(move: { from: Square; to: Square } | null): void {
    this.last.forEach((mesh, i) => {
      mesh.visible = move !== null;
      if (move) mesh.position.copy(squarePosition(i ? move.to : move.from)).setY(0.006);
    });
  }

  setCheck(square: Square | null): void {
    this.check.visible = square !== null;
    if (square) this.check.position.copy(squarePosition(square)).setY(0.01);
  }

  /** Draws an arched arrow for a suggested move. */
  showHint(from: Square, to: Square): void {
    this.clearHint();
    const a = squarePosition(from).setY(0.15);
    const b = squarePosition(to).setY(0.3);
    const height = 0.9 + a.distanceTo(b) * 0.2;
    const middle = a.clone().lerp(b, 0.5).setY(height);
    const curve = new CatmullRomCurve3([a, a.clone().lerp(middle, 0.5).setY(height * 0.8), middle, b.clone().lerp(middle, 0.5).setY(height * 0.85), b]);
    const material = flat(0x8ff0c4, 0.92);
    const tube = new Mesh(new TubeGeometry(curve, 48, 0.045, 10), material);
    const tip = new Mesh(new ConeGeometry(0.14, 0.32, 20), material);
    tip.position.copy(b);
    tip.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), curve.getTangent(1));
    const spot = new Mesh(this.halo, this.glowing(0x8ff0c4, 0.9));
    spot.position.copy(squarePosition(to)).setY(0.014);
    this.hint.add(tube, tip, spot);
    const total = tube.geometry.index?.count ?? 0;
    tip.visible = false;
    void this.animator.run(0.55, (t) => {
      tube.geometry.setDrawRange(0, Math.floor((total * t) / 3) * 3);
      if (t >= 1) tip.visible = true;
    });
  }

  clearHint(): void {
    for (const child of this.hint.children) {
      const mesh = child as Mesh;
      (mesh.material as MeshBasicMaterial).dispose();
      if (mesh.geometry !== this.halo) mesh.geometry.dispose();
    }
    this.hint.clear();
  }

  /** Breathes the selection and check glows. */
  step(time: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
    (this.selected.material as MeshBasicMaterial).opacity = 0.7 + 0.3 * pulse;
    ((this.turn.children[1] as Mesh).material as MeshBasicMaterial).opacity = 0.45 + 0.45 * pulse;
    this.check.scale.setScalar(1.05 + 0.25 * pulse);
    (this.check.material as MeshBasicMaterial).opacity = 0.75 + 0.25 * pulse;
  }
}
