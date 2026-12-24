import {
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  DirectionalLight,
  type Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Color, PieceSymbol, Square } from 'chess.js';
import type { Played, Target } from '../game/match';
import { Ambience } from './ambience';
import { Animator, easeBounce, easeIn, easeInOut, easeOut } from './animator';
import { createBoard, squarePosition } from './board';
import { Effects } from './effects';
import { Markers } from './markers';
import { CHIP_COLOR, PIECE_HEIGHT, PieceModel, SPELL_COLOR, ghostOf, useSimpleMaterials } from './pieces';
import type { Style } from './style';

export type View = 'player' | 'top';
/** Moments worth a sound. */
export type Impact = 'move' | 'capture' | 'castle' | 'promote' | 'spell' | 'fire';

export interface Placement {
  type: PieceSymbol;
  color: Color;
  square: Square;
}

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const LIFT = 0.28;
/** Main light, light from behind, and drifting motes. */
const LIGHTS: Record<Style, { key: number; rim: number; rimPower: number; dust: number; dustSize: number }> = {
  classic: { key: 0xffe0b0, rim: 0x8fd8c4, rimPower: 1.1, dust: 0xffd9a0, dustSize: 0.07 },
  magic: { key: 0xffe6cf, rim: 0xa78bff, rimPower: 2.6, dust: 0xb9a0ff, dustSize: 0.12 },
};
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Studio softboxes baked into a reflection map, so stone and brass have something to reflect. */
function studio(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  room.add(new Mesh(new BoxGeometry(24, 14, 24), new MeshBasicMaterial({ color: 0x14211d, side: BackSide })));
  const panel = (color: number, power: number, size: [number, number, number], at: [number, number, number]): void => {
    const material = new MeshBasicMaterial({ color });
    material.color.multiplyScalar(power);
    const mesh = new Mesh(new BoxGeometry(...size), material);
    mesh.position.set(...at);
    room.add(mesh);
  };
  // Off to one side, so neither seat nor the top view sees it mirrored in the board.
  panel(0xffe2b4, 9, [5, 0.2, 9], [-6, 6.8, 0]);
  panel(0xffc27a, 7, [0.2, 6, 5], [-11.8, 1, 3]);
  panel(0x9fe0cf, 4, [0.2, 7, 7], [11.8, 1, -4]);
  panel(0xfff1da, 5, [8, 3, 0.2], [2, 3, 11.8]);
  panel(0xffd9a0, 3.5, [10, 2, 0.2], [0, 4, -11.8]);
  const generator = new PMREMGenerator(renderer);
  const texture = generator.fromScene(room, 0.03).texture;
  generator.dispose();
  return texture;
}

/** The 3D table: draws the board, animates moves and turns taps into squares. */
export class Stage {
  /** Called with the tapped square, or null for a tap off the board. */
  onTap: (square: Square | null) => void = () => undefined;
  /** Called when a piece touches down, breaks, or casts a spell. */
  onImpact: (kind: Impact) => void = () => undefined;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(32, 1, 0.5, 80);
  private readonly controls: OrbitControls;
  private readonly animator = new Animator();
  private readonly markers: Markers;
  private readonly effects: Effects;
  private readonly pieces = new Map<Square, PieceModel>();
  private readonly canvas: HTMLCanvasElement;

  private selected: { square: Square; targets: readonly Target[] } | null = null;
  private ghost: { square: Square; group: Group } | null = null;
  private side: Color = 'w';
  private view: View = 'player';
  private showcase = false;
  private insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  private shake = 0;
  private time = 0;
  private lastFrame = 0;
  private dirtyUntil = 0;
  /** Set by `wake` and cleared by drawing, so no change can go undrawn. */
  private stale = true;
  private cameraMove = 0;
  private maxPixelRatio = 2;
  /** Rises when the board is rebuilt, so moves still animating know to stop. */
  private epoch = 0;
  private slowness = 16;
  private wasActive = false;
  /** Until when slow frames say nothing about the device, because a style is being built. */
  private building = 0;
  private readonly key = new DirectionalLight(0xffffff, 2.6);
  private readonly rim = new DirectionalLight(0xffffff, 1.1);
  private style: Style;
  /** Boards take a moment to paint, so each is made once, when first needed. */
  private readonly boards: Partial<Record<Style, Group>> = {};
  private ambience: Ambience | null = null;
  /** The piece in motion, whose wings are not idle. */
  private mover: PieceModel | null = null;

  constructor(canvas: HTMLCanvasElement, style: Style) {
    this.canvas = canvas;
    this.style = style;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Shadows change only when a piece does, so redraw them on request.
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.environment = studio(this.renderer);
    this.scene.environmentIntensity = 0.62;

    const key = this.key;
    key.position.set(-6, 11, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 5;
    key.shadow.normalBias = 0.025;
    key.shadow.bias = -0.0004;
    Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 26 });
    this.rim.position.set(7, 5, -8);
    this.scene.add(key, this.rim, new HemisphereLight(0xfff0d8, 0x1c3a30, 0.55));

    this.markers = new Markers(this.scene, this.animator);
    this.effects = new Effects(this.scene);
    this.effects.setDust(!reducedMotion());
    this.dress(style);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.7;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = 1.35;
    this.controls.addEventListener('change', () => this.wake());

    this.listen();
    this.resize();
    requestAnimationFrame(this.frame);
  }

  // ----- Style -----

  /** Changes the look of everything on the table, wherever the pieces stand. */
  setStyle(style: Style): void {
    if (style === this.style) return;
    this.dress(style);
    // Finishes running moves first, so every piece is on its square.
    this.animator.finish();
    const placements = [...this.pieces].map(([square, { kind, color }]) => ({ type: kind, color, square }));
    this.setPosition(placements, true);
  }

  /** Swaps board, lights and surroundings. */
  private dress(style: Style): void {
    this.style = style;
    this.building = performance.now() + 2000;
    const { key, rim, rimPower, dust, dustSize } = LIGHTS[style];
    this.key.color.set(key);
    this.rim.color.set(rim);
    this.rim.intensity = rimPower;
    this.effects.setDustColor(dust, dustSize);
    this.markers.setStyle(style);
    if (!this.boards[style]) {
      const board = createBoard(style);
      this.boards[style] = board;
      this.scene.add(board);
      if (!this.key.castShadow) this.flatten();
    }
    for (const [name, board] of Object.entries(this.boards)) board.visible = name === style;
    if (style === 'magic' && !this.ambience) {
      this.ambience = new Ambience();
      this.scene.add(this.ambience);
    }
    if (this.ambience) this.ambience.visible = style === 'magic';
    this.wake();
  }

  // ----- Pieces -----

  /** Replaces all pieces. With `drop`, they fall into place file by file. */
  setPosition(placements: readonly Placement[], drop = false): void {
    this.epoch++;
    this.mover = null;
    this.animator.finish();
    this.deselect();
    this.markers.clearHint();
    for (const piece of this.pieces.values()) this.discard(piece);
    this.pieces.clear();
    for (const { type, color, square } of placements) {
      const piece = this.place(type, color, square);
      if (!drop || reducedMotion()) continue;
      const file = square.charCodeAt(0) - 97;
      const rank = Number(square[1]);
      const delay = (color === 'w' ? rank - 1 : 8 - rank) * 0.1 + Math.abs(file - 3.5) * 0.045;
      piece.position.y = 7;
      piece.visible = false;
      void this.animator.run(
        0.62,
        (t) => {
          piece.visible = true;
          piece.position.y = 7 * (1 - t);
        },
        easeBounce,
        delay,
      );
    }
    this.wake();
  }

  private place(type: PieceSymbol, color: Color, square: Square): PieceModel {
    const piece = new PieceModel(type, color, this.style);
    piece.position.copy(squarePosition(square));
    this.scene.add(piece);
    this.pieces.set(square, piece);
    return piece;
  }

  private discard(piece: PieceModel): void {
    this.scene.remove(piece);
    piece.dispose();
  }

  /** Animates a move that the rules have already accepted. */
  async playMove(move: Played): Promise<void> {
    this.deselect();
    this.markers.clearHint();
    this.markers.setCheck(null);
    const piece = this.pieces.get(move.from);
    if (!piece) return;
    const victim = move.captured ? this.pieces.get(move.captured.square) : undefined;
    if (move.captured) this.pieces.delete(move.captured.square);
    this.pieces.delete(move.from);
    this.pieces.set(move.to, piece);
    this.markers.setLast(move);

    const start = piece.position.clone();
    const end = squarePosition(move.to);
    const distance = start.clone().setY(0).distanceTo(end);
    const jump = move.piece === 'n' ? 1.5 : victim ? 1.05 : 0.38;
    const duration = 0.34 + distance * 0.055;
    const heading = end.clone().sub(start).setY(0).normalize();
    const lean = new Vector3(heading.z, 0, -heading.x);
    const rook = move.rook;
    const { epoch } = this;
    const magic = this.style === 'magic';
    this.mover = piece;
    if (magic && piece.winged) await this.face(piece, heading);
    if (magic && victim && epoch === this.epoch) await this.cast(piece, victim, heading);
    if (epoch !== this.epoch) {
      if (victim) this.discard(victim);
      return;
    }
    const angle = piece.rotation.y;
    const travel = this.animator.run(
      duration,
      (t) => {
        piece.position.lerpVectors(start, end, t);
        piece.position.y = start.y * (1 - t) + Math.sin(Math.PI * t) * jump;
        const tilt = Math.sin(Math.PI * 2 * t) * 0.16;
        piece.rotation.set(lean.x * tilt, angle, lean.z * tilt);
        if (!magic) return;
        if (piece.winged) piece.flap(0.35 + Math.sin(t * Math.PI * 7) * 0.75);
        if (!reducedMotion()) this.effects.trail(piece.position.clone().setY(piece.position.y + 0.15), SPELL_COLOR[piece.color]);
      },
      victim ? (t) => easeIn(t) * 0.45 + easeInOut(t) * 0.55 : easeInOut,
    );
    if (rook) void this.slideRook(rook.from, rook.to, duration * 0.55);
    if (victim && move.captured && !magic) {
      const at = squarePosition(move.captured.square);
      void this.animator.run(0.001, () => undefined, easeOut, duration * 0.82).then(() => {
        this.discard(victim);
        if (epoch !== this.epoch) return;
        this.effects.shatter(at, PIECE_HEIGHT[victim.kind] * 0.85, CHIP_COLOR[victim.color], heading);
        this.shake = reducedMotion() ? 0 : 0.09;
        this.onImpact('capture');
      });
    }
    await travel;
    if (epoch !== this.epoch) return;
    if (!victim || magic) this.onImpact('move');
    if (piece.winged) {
      piece.flap(0);
      await this.face(piece, null);
      if (epoch !== this.epoch) return;
    }
    piece.rotation.set(0, piece.restAngle, 0);
    this.mover = null;
    if (move.promotion) await this.promote(move.to, move.promotion);
  }

  /** Turns a dragon towards where it flies, or back to its resting pose. */
  private face(piece: PieceModel, heading: Vector3 | null): Promise<void> {
    const start = piece.rotation.y;
    const goal = heading ? Math.atan2(-heading.z, heading.x) : piece.restAngle;
    const turn = Math.atan2(Math.sin(goal - start), Math.cos(goal - start));
    return this.animator.run(0.22, (t) => {
      piece.rotation.y = start + turn * t;
      if (heading) piece.flap(t * 0.8);
    });
  }

  /**
   * Strikes the victim from a distance: dragons breathe fire, everyone else
   * throws a bolt of light. The victim then dissolves while the winner sets off.
   */
  private async cast(piece: PieceModel, victim: PieceModel, heading: Vector3): Promise<void> {
    const { epoch } = this;
    const calm = reducedMotion();
    const color = SPELL_COLOR[piece.color];
    const base = piece.position.clone();
    const from = base.clone().setY(PIECE_HEIGHT[piece.kind] * 0.82).addScaledVector(heading, piece.winged ? 0.34 : 0.2);
    const to = victim.position.clone().setY(PIECE_HEIGHT[victim.kind] * 0.55);
    this.onImpact(piece.winged ? 'fire' : 'spell');
    await this.animator.run(piece.winged ? 0.6 : 0.34, (t) => {
      // Leans back, then into the strike.
      piece.position.copy(base).addScaledVector(heading, Math.sin(t * Math.PI * 2) * -0.07);
      victim.setGlow(piece.winged ? 0xff5a1c : color, t * t * 1.3);
      if (calm) return;
      if (piece.winged) this.effects.fire(from, to);
      else this.effects.trail(from.clone().lerp(to, t).setY(from.y + (to.y - from.y) * t + Math.sin(t * Math.PI) * 0.35), color, 7);
    });
    if (epoch !== this.epoch) return;
    piece.position.copy(base);
    this.onImpact('capture');
    if (!calm) this.effects.burst(victim.position, PIECE_HEIGHT[victim.kind], color);
    void this.animator
      .run(
        0.32,
        (t) => {
          victim.scale.setScalar(Math.max(0.01, 1 - t));
          victim.position.y = t * 0.5;
          victim.rotation.y = victim.restAngle + t * 5;
        },
        easeIn,
      )
      .then(() => this.discard(victim));
  }

  private async slideRook(from: Square, to: Square, delay: number): Promise<void> {
    const rook = this.pieces.get(from);
    if (!rook) return;
    this.pieces.delete(from);
    this.pieces.set(to, rook);
    const start = squarePosition(from);
    const end = squarePosition(to);
    const { epoch } = this;
    await this.animator.run(
      0.42,
      (t) => {
        rook.position.lerpVectors(start, end, t);
        rook.position.y = Math.sin(Math.PI * t) * 0.9;
      },
      easeInOut,
      delay,
    );
    if (epoch === this.epoch) this.onImpact('castle');
  }

  /** Spins the pawn away and the new piece in. */
  private async promote(square: Square, type: PieceSymbol): Promise<void> {
    const pawn = this.pieces.get(square);
    if (!pawn) return;
    const { epoch } = this;
    await this.animator.run(0.22, (t) => {
      pawn.scale.setScalar(1 - t * 0.98);
      pawn.rotation.y = t * 5;
    });
    if (epoch !== this.epoch) return;
    this.discard(pawn);
    const piece = this.place(type, pawn.color, square);
    piece.scale.setScalar(0.01);
    this.onImpact('promote');
    if (this.style === 'magic' && !reducedMotion()) this.effects.burst(piece.position, 1, SPELL_COLOR[piece.color]);
    await this.animator.run(
      0.5,
      (t) => {
        piece.scale.setScalar(Math.max(0.01, t));
        piece.rotation.y = piece.restAngle + (1 - t) * 6;
        piece.setGlow(0xffb84a, (1 - t) * 1.4);
      },
      easeOut,
    );
  }

  /** Plays a move backwards and restores whatever it captured. */
  async undoMove(move: Played): Promise<void> {
    this.deselect();
    this.markers.clearHint();
    this.markers.setCheck(null);
    this.markers.setLast(null);
    let piece = this.pieces.get(move.to);
    if (!piece) return;
    if (move.promotion) {
      this.discard(piece);
      piece = this.place('p', move.color, move.to);
    }
    const mover = piece;
    this.pieces.delete(move.to);
    this.pieces.set(move.from, mover);
    const slide = (model: PieceModel, from: Square, to: Square): Promise<void> => {
      const start = squarePosition(from);
      const end = squarePosition(to);
      return this.animator.run(0.3, (t) => {
        model.position.lerpVectors(start, end, t);
        model.position.y = Math.sin(Math.PI * t) * 0.5;
      });
    };
    const moves = [slide(mover, move.to, move.from)];
    const rook = move.rook && this.pieces.get(move.rook.to);
    if (move.rook && rook) {
      this.pieces.delete(move.rook.to);
      this.pieces.set(move.rook.from, rook);
      moves.push(slide(rook, move.rook.to, move.rook.from));
    }
    if (move.captured) {
      const back = this.place(move.captured.type, move.color === 'w' ? 'b' : 'w', move.captured.square);
      back.scale.setScalar(0.01);
      moves.push(this.animator.run(0.35, (t) => back.scale.setScalar(Math.max(0.01, t)), easeOut, 0.1));
    }
    await Promise.all(moves);
  }

  // ----- Highlights -----

  /** Lifts a piece and marks where it can go. `guarded` squares get a cross. */
  select(square: Square, targets: readonly Target[], guarded: readonly Square[] = []): void {
    this.deselect();
    const piece = this.pieces.get(square);
    if (!piece) return;
    this.selected = { square, targets };
    this.markers.clearHint();
    this.markers.showTargets(square, targets, guarded);
    for (const target of targets) if (target.kind === 'capture') this.pieces.get(target.to)?.setGlow(0xff3a1c, 0.28);
    void this.animator.run(
      0.18,
      (t) => {
        if (this.selected?.square === square) piece.position.y = LIFT * t;
      },
      easeOut,
    );
    this.wake();
  }

  deselect(): void {
    if (!this.selected) return;
    const { square, targets } = this.selected;
    this.selected = null;
    for (const target of targets) this.pieces.get(target.to)?.setGlow(0, 0);
    this.markers.clearTargets();
    this.clearGhost();
    const piece = this.pieces.get(square);
    if (piece) {
      const from = piece.position.y;
      void this.animator.run(
        0.14,
        (t) => {
          // It may have moved, or been picked up again, in the meantime.
          if (this.pieces.get(square) === piece && this.selected?.square !== square) piece.position.y = from * (1 - t);
        },
        easeIn,
      );
    }
    this.wake();
  }

  /** Shakes a piece's head: it cannot move. */
  refuse(square: Square): void {
    const piece = this.pieces.get(square);
    if (!piece) return;
    const angle = piece.restAngle;
    void this.animator.run(0.35, (t) => {
      piece.rotation.y = angle + Math.sin(t * Math.PI * 4) * 0.22 * (1 - t);
    });
  }

  markLast(move: { from: Square; to: Square } | null): void {
    this.markers.setLast(move);
    this.wake();
  }

  /** Lights the edge of the board on the side that has to move. */
  setTurn(color: Color | null): void {
    this.markers.setTurn(color);
    this.wake();
  }

  markCheck(square: Square | null): void {
    this.markers.setCheck(square);
    this.wake();
  }

  showHint(from: Square, to: Square): void {
    this.deselect();
    this.markers.showHint(from, to);
    this.wake();
  }

  /** Topples the beaten king; `celebrate` adds confetti. */
  async finish(loser: Square | null, celebrate: boolean): Promise<void> {
    if (celebrate && !reducedMotion()) this.effects.celebrate();
    const king = loser ? this.pieces.get(loser) : undefined;
    if (!king) return;
    const start = king.position.clone();
    const { epoch } = this;
    await this.animator.run(
      0.95,
      (t) => {
        king.rotation.z = -t * (Math.PI / 2 - 0.12);
        king.position.set(start.x - t * 0.35, t * 0.3, start.z);
      },
      easeBounce,
      0.25,
    );
    if (epoch === this.epoch) this.onImpact('move');
  }

  // ----- Camera -----

  /** Space covered by interface panels, in CSS pixels. */
  setInsets(insets: Insets): void {
    const same = (Object.keys(insets) as (keyof Insets)[]).every((k) => Math.abs(insets[k] - this.insets[k]) < 2);
    if (same) return;
    this.insets = insets;
    this.resize();
  }

  /** Turns the board to a side, seen from the player's seat or straight above. */
  setView(side: Color, view: View = this.view, animate = true): void {
    this.side = side;
    this.view = view;
    const end = this.seat();
    const move = ++this.cameraMove;
    if (!animate || reducedMotion()) {
      this.applyCamera(end.azimuth, end.polar, end.distance);
      return;
    }
    const from = this.currentSeat();
    let turn = end.azimuth - from.azimuth;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.controls.enabled = false;
    void this.animator
      .run(1.0, (t) => {
        if (move !== this.cameraMove) return;
        this.applyCamera(
          from.azimuth + turn * t,
          MathUtils.lerp(from.polar, end.polar, t),
          MathUtils.lerp(from.distance, end.distance, t),
        );
      })
      .then(() => {
        if (move === this.cameraMove) this.controls.enabled = true;
      });
  }

  get currentView(): View {
    return this.view;
  }

  /** Slow orbit behind the menu. */
  setShowcase(on: boolean): void {
    this.showcase = on;
    this.controls.enabled = !on;
    if (on) {
      this.cameraMove++;
      this.orbit();
    }
    this.wake();
  }

  /** Places the camera on its slow circle around the menu board. */
  private orbit(): void {
    const portrait = this.freeWidth() < this.freeHeight() * 0.9;
    const azimuth = (reducedMotion() ? 0 : this.time * 0.09) + 0.5;
    this.applyCamera(azimuth, 1.0, this.fit(Math.PI / 4, 1.0) * (portrait ? 0.8 : 0.85));
  }

  private currentSeat(): { azimuth: number; polar: number; distance: number } {
    const offset = this.camera.position.clone().sub(this.controls.target);
    return {
      azimuth: Math.atan2(offset.x, offset.z),
      polar: Math.acos(MathUtils.clamp(offset.y / offset.length(), -1, 1)),
      distance: offset.length(),
    };
  }

  /** The resting camera for the current side and view, fitted to the free space. */
  private seat(): { azimuth: number; polar: number; distance: number } {
    const portrait = this.freeWidth() < this.freeHeight();
    const polar = this.view === 'top' ? 0.02 : portrait ? 0.55 : 0.82;
    const azimuth = this.side === 'w' ? 0 : Math.PI;
    return { azimuth, polar, distance: this.fit(azimuth, polar) };
  }

  private freeWidth(): number {
    return Math.max(120, this.canvas.clientWidth - this.insets.left - this.insets.right);
  }

  private freeHeight(): number {
    return Math.max(120, this.canvas.clientHeight - this.insets.top - this.insets.bottom);
  }

  /** Nearest distance at which the whole board and its back rank stay visible. */
  private fit(azimuth: number, polar: number): number {
    const probe = new PerspectiveCamera(this.camera.fov, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    const limitX = this.freeWidth() / this.canvas.clientWidth;
    const limitY = this.freeHeight() / this.canvas.clientHeight;
    const corners = [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) => [new Vector3(x * 4.53, -0.3, z * 4.53), new Vector3(x * 3.9, 1.5, z * 3.9)]),
    );
    let near = 6;
    let far = 70;
    for (let i = 0; i < 24; i++) {
      const middle = (near + far) / 2;
      probe.position.setFromSphericalCoords(middle, Math.max(polar, 0.001), azimuth);
      probe.lookAt(0, 0, 0);
      probe.updateMatrixWorld();
      const fits = corners.every((corner) => {
        const p = corner.clone().project(probe);
        return Math.abs(p.x) <= limitX * 0.985 && Math.abs(p.y) <= limitY * 0.985;
      });
      if (fits) far = middle;
      else near = middle;
    }
    return far;
  }

  private applyCamera(azimuth: number, polar: number, distance: number): void {
    this.camera.position.setFromSphericalCoords(distance, Math.max(polar, 0.02), azimuth);
    this.camera.position.add(this.controls.target);
    this.camera.lookAt(this.controls.target);
    // Taps are matched against these matrices, possibly before the next frame.
    this.camera.updateMatrixWorld();
    this.controls.minDistance = distance * 0.5;
    this.controls.maxDistance = distance * 1.4;
    this.wake();
  }

  /** Matches the drawing buffer to the element and refits the camera. */
  resize(): void {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Shift the picture so the board is centred in the space the panels leave free.
    const dx = (this.insets.right - this.insets.left) / 2;
    const dy = (this.insets.bottom - this.insets.top) / 2;
    this.camera.setViewOffset(width, height, dx, dy, width, height);
    this.camera.updateProjectionMatrix();
    if (this.showcase) {
      this.orbit();
      return;
    }
    this.controls.enabled = true;
    this.setView(this.side, this.view, false);
  }

  // ----- Input -----

  private listen(): void {
    let down: { x: number; y: number; id: number } | null = null;
    this.canvas.addEventListener('pointerdown', (event) => {
      down = event.isPrimary ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
    });
    this.canvas.addEventListener('pointerup', (event) => {
      if (!down || down.id !== event.pointerId) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      // A drag turns the board; only a still tap picks a square.
      if (moved < 10 && !this.showcase) this.onTap(this.pick(event.clientX, event.clientY));
    });
    this.canvas.addEventListener('pointercancel', () => (down = null));
    this.canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' && !event.buttons) this.hover(event.clientX, event.clientY);
    });
    // Phones may take the graphics context away in the background. Reflections
    // are drawn once at start, so they have to be drawn again.
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.scene.environment = studio(this.renderer);
      this.wake();
    });
    new ResizeObserver(() => this.resize()).observe(this.canvas);
  }

  /** Previews the landing square under a mouse pointer. */
  private hover(x: number, y: number): void {
    const square = this.showcase ? null : this.pick(x, y);
    const isTarget = square !== null && this.selected?.targets.some((t) => t.to === square);
    const occupied = square !== null && this.pieces.has(square);
    this.canvas.style.cursor = isTarget || occupied ? 'pointer' : 'grab';
    if (!isTarget || !this.selected || !square) {
      this.clearGhost();
      return;
    }
    if (this.ghost?.square === square) return;
    this.clearGhost();
    const piece = this.pieces.get(this.selected.square);
    if (!piece || occupied) return;
    const group = ghostOf(piece.kind, piece.restAngle, this.style);
    group.position.copy(squarePosition(square));
    this.scene.add(group);
    this.ghost = { square, group };
    this.wake();
  }

  private clearGhost(): void {
    if (!this.ghost) return;
    this.scene.remove(this.ghost.group);
    this.ghost = null;
    this.wake();
  }

  /** Where a point in the scene appears on the page. */
  private toScreen(point: Vector3): { x: number; y: number } {
    const p = point.clone().project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  /** Page position of a square's centre, or of a point above it. */
  squareOnScreen(square: Square, height = 0): { x: number; y: number } {
    return this.toScreen(squarePosition(square).setY(height));
  }

  /**
   * Finds the square a tap means. Tall pieces hide the squares behind them, so
   * this compares the tap with each piece's whole on-screen height and with
   * each open square's centre, and takes the closest. Marked targets get a head
   * start, so a dot half hidden by a piece still wins; near-ties go to the
   * piece in front, which is the one you see.
   */
  private pick(x: number, y: number): Square | null {
    let best: Square | null = null;
    let bestScore = Infinity;
    const eye = this.camera.position;
    for (let file = 0; file < 8; file++) {
      for (let rank = 1; rank <= 8; rank++) {
        const square = ('abcdefgh'[file] + String(rank)) as Square;
        const base = this.squareOnScreen(square);
        const edge = this.toScreen(squarePosition(square).add(new Vector3(0.5, 0, 0)));
        const reach = Math.hypot(edge.x - base.x, edge.y - base.y);
        const piece = this.pieces.get(square);
        let distance = Math.hypot(x - base.x, y - base.y);
        if (piece) {
          const top = this.toScreen(squarePosition(square).setY(PIECE_HEIGHT[piece.kind] * 0.85));
          const length = (top.x - base.x) ** 2 + (top.y - base.y) ** 2;
          const along = length ? ((x - base.x) * (top.x - base.x) + (y - base.y) * (top.y - base.y)) / length : 0;
          const t = MathUtils.clamp(along, 0, 1);
          distance = Math.hypot(x - (base.x + (top.x - base.x) * t), y - (base.y + (top.y - base.y) * t));
        }
        if (distance > reach * 1.45) continue;
        let score = distance / reach + squarePosition(square).distanceTo(eye) * 0.05;
        if (this.selected?.targets.some((target) => target.to === square)) score -= 0.4;
        if (this.selected?.square === square) score += 0.2;
        if (score < bestScore) {
          bestScore = score;
          best = square;
        }
      }
    }
    return best;
  }

  // ----- Loop -----

  /** Keeps the loop at full rate for a moment; idle frames are throttled. */
  private wake(): void {
    this.stale = true;
    this.dirtyUntil = performance.now() + 400;
  }

  /** Lowers the resolution when a device cannot keep up, so play stays smooth. */
  private adapt(frameMs: number): void {
    // Long gaps mean a hidden tab, not slow drawing.
    if (frameMs > 1000) return;
    this.slowness += (frameMs - this.slowness) * 0.03;
    // Battery savers cap phones at 30 frames a second. That is not slowness.
    if (this.slowness < 42) return;
    if (Math.min(devicePixelRatio, this.maxPixelRatio) <= 1) {
      if (this.key.castShadow) this.simplify();
      return;
    }
    this.maxPixelRatio = Math.max(1, Math.min(devicePixelRatio, this.maxPixelRatio) - 0.5);
    this.slowness = 16;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.maxPixelRatio));
  }

  /** Last resort for very slow devices: no shadows, no lacquer. */
  private simplify(): void {
    this.key.castShadow = false;
    useSimpleMaterials();
    this.flatten();
  }

  /** Removes the lacquer from everything already in the scene. */
  private flatten(): void {
    this.scene.traverse((object) => {
      if (object instanceof Mesh && object.material instanceof MeshPhysicalMaterial) {
        object.material.clearcoat = 0;
        object.material.needsUpdate = true;
      }
    });
  }

  /** Moves the candles and flyers, and lets resting dragons breathe. */
  private enliven(): void {
    this.ambience?.step(this.time);
    for (const [square, piece] of this.pieces) {
      if (piece.winged && piece !== this.mover) piece.flap(0.07 + 0.07 * Math.sin(this.time * 1.7 + square.charCodeAt(0)));
    }
  }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const active =
      this.animator.busy || this.effects.busy || (this.showcase && !reducedMotion()) || (this.selected !== null && this.effects.drifting) || this.stale || now < this.dirtyUntil;
    // Idle frames only move dust and glows, so a phone can rest at half rate or stop.
    if (!active && (!this.effects.drifting || now - this.lastFrame < 32)) return;
    if (this.animator.busy || this.effects.busy || this.stale || now < this.dirtyUntil) this.renderer.shadowMap.needsUpdate = true;
    if (active && this.wasActive && now > this.building) this.adapt(now - this.lastFrame);
    this.wasActive = active;
    this.stale = false;
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.time += dt;
    this.animator.step(reducedMotion() ? dt * 3 : dt);
    this.effects.step(dt);
    this.markers.step(this.time);
    if (this.style === 'magic' && !reducedMotion()) this.enliven();
    if (this.showcase) {
      if (!reducedMotion()) this.orbit();
    } else if (this.controls.enabled) this.controls.update();
    const still = this.camera.position.clone();
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= 0.82;
    }
    this.renderer.render(this.scene, this.camera);
    this.camera.position.copy(still);
  };
}
