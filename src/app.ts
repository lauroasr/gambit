import QRCode from 'qrcode';
import { AiClient } from './ai/client';
import type { Level, SearchResult } from './ai/search';
import { type Color, Match, type PieceSymbol, type Played, type Square, isPlayable, other } from './game/match';
import { IMMORTAL_GAME } from './game/showcase';
import { type Actor, type Lang, applyLang, lang, t } from './i18n';
import type { Role, RoomState } from './net/protocol';
import { Room } from './net/room';
import { isSecret } from './net/secret';
import { Stage, reducedMotion } from './scene/stage';
import { storage } from './storage';
import { askConfirm, askPromotion, byId, renderCaption, renderPlayer, setTool, toast } from './ui/hud';
import { icon } from './ui/icons';
import { Sound } from './ui/sound';

type Mode =
  | { kind: 'ai'; level: Level; human: Color }
  | { kind: 'local' }
  | { kind: 'online'; room: Room };

interface SavedGame {
  mode: Exclude<Mode, { kind: 'online' }> | { kind: 'online'; secret: string };
  moves: string[];
}

/** At most one unfinished game of each kind. */
type SavedGames = Partial<Record<Mode['kind'], SavedGame>>;

const SAVE_KEY = 'gambit.save';
/** When the panels sit beside the board. The same query as in style.css. */
const BESIDE =
  '(min-width: 860px) and (min-aspect-ratio: 11/10), (max-height: 520px) and (orientation: landscape)';
const POINTS: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const chosen = (name: string): string =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '';
const chosenColor = (name: string): Color => {
  const value = chosen(name);
  if (value === 'w' || value === 'b') return value;
  return Math.random() < 0.5 ? 'w' : 'b';
};

/** Ties the rules, the 3D stage, the opponents and the interface together. */
export class App {
  readonly stage = new Stage(byId<HTMLCanvasElement>('stage'));
  readonly match: { current: Match } = { current: new Match() };
  private readonly sound = new Sound();
  private readonly ai = new AiClient();
  private mode: Mode | null = null;
  private selected: Square | null = null;
  /** Changes whenever a game starts, ends or rewinds, so late results are dropped. */
  private session = 0;
  private busy = false;
  private choosing = false;
  private hinting = false;
  private online: { game: number; over: boolean; role: Role } = { game: 0, over: false, role: 'host' };
  /** Visitors the host chose not to seat, so they are asked about once. */
  private readonly declined = new Set<string>();
  /** The ending has played out and the result can be shown. */
  private resultReady = false;
  private aiDown = false;
  /** Animations run one after another even when moves arrive in a burst. */
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;

  constructor() {
    this.stage.onTap = (square) => void this.tap(square);
    this.stage.onImpact = (kind) => {
      if (!this.mode) return;
      if (kind === 'capture') this.sound.capture();
      else this.sound.move();
      navigator.vibrate?.(kind === 'capture' ? [18, 30, 24] : 10);
    };
    this.bind();
    window.addEventListener('hashchange', () => this.openLink());
    if (!this.openLink()) this.showMenu();
  }

  private get game(): Match {
    return this.match.current;
  }

  // ----- Menu -----

  private bind(): void {
    // iPhones count the end of a touch, not its start, as permission for audio.
    for (const type of ['pointerdown', 'pointerup']) {
      addEventListener(type, () => this.sound.unlock(), { capture: true });
    }
    addEventListener('resize', () => {
      if (this.mode) this.measure();
    });
    byId('go-ai').onclick = (): void => this.showPanel('menu-ai');
    byId('go-online').onclick = (): void => this.showPanel('menu-online');
    byId('go-local').onclick = (): void => this.begin({ kind: 'local' });
    for (const back of document.querySelectorAll<HTMLElement>('[data-home]')) {
      back.onclick = (): void => this.showPanel('menu-home');
    }
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="level"]')) {
      input.onchange = (): void => this.drawMenuText();
    }
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="lang"]')) {
      input.onchange = (): void => this.changeLang(input.value as Lang);
    }
    byId('language').onclick = (): void => this.changeLang(lang() === 'en' ? 'pt' : 'en');
    byId('start-ai').onclick = (): void =>
      this.begin({ kind: 'ai', level: chosen('level') as Level, human: chosenColor('ai-color') });
    byId('start-online').onclick = (): void => this.openRoom(Room.create(chosenColor('online-color')));

    byId('to-menu').innerHTML = icon('menu');
    byId('to-menu').onclick = (): void => this.showMenu();
    const drawSound = (): void => {
      byId('sound').innerHTML = icon(this.sound.enabled ? 'soundOn' : 'soundOff');
      byId('sound').setAttribute('aria-pressed', String(this.sound.enabled));
    };
    byId('sound').onclick = (): void => {
      this.sound.toggle();
      drawSound();
    };
    drawSound();
    this.drawTools();
    byId('undo').onclick = (): void => this.undo();
    byId('hint').onclick = (): void => void this.hint();
    byId('view').onclick = (): void => {
      const top = this.stage.currentView === 'player';
      this.stage.setView(this.facing, top ? 'top' : 'player');
      this.drawTools();
    };
    byId('flip').onclick = (): void => {
      this.facing = other(this.facing);
      this.stage.setView(this.facing);
      this.render();
    };
    byId('resign').onclick = (): void => {
      if (this.game.outcome().kind === 'playing') void this.resign();
      else this.again();
    };

    byId('copy-link').onclick = (): void => void this.copyLink();
    byId('share-link').onclick = (): void => void this.shareLink();
    byId('cancel-invite').onclick = (): void => this.cancelInvite();
    const invite = byId<HTMLDialogElement>('invite');
    invite.oncancel = (event): void => event.preventDefault();
    // Browsers close a dialog on a second Escape regardless. The link is still needed.
    invite.onclose = (): void => {
      if (this.isInviting && !invite.open) invite.showModal();
    };
    byId('result-look').onclick = (): void => byId<HTMLDialogElement>('result').close();
    byId('result-menu').onclick = (): void => this.showMenu();
    byId('result-again').onclick = (): void => this.again();
  }

  private facing: Color = 'w';

  /** Switches language in place, during a game too. */
  private changeLang(next: Lang): void {
    applyLang(next);
    this.drawMenuText();
    this.drawTools();
    this.render();
    if (this.selected) this.describeSelection(this.selected);
  }

  private drawTools(): void {
    const { tools } = t();
    const over = this.mode !== null && this.game.outcome().kind !== 'playing';
    byId('language').textContent = lang() === 'en' ? 'PT' : 'EN';
    setTool('undo', 'undo', tools.undo);
    setTool('hint', 'hint', tools.hint);
    setTool('view', 'view', this.stage.currentView === 'top' ? tools.threeD : tools.top);
    setTool('flip', 'flip', tools.turn);
    setTool('resign', over ? 'rematch' : 'resign', over ? tools.rematch : tools.resign);
  }

  /** Fills the menu text that depends on choices or on saved games. */
  private drawMenuText(): void {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="lang"]')) {
      input.checked = input.value === lang();
    }
    const text = t();
    byId('level-note').textContent = text.levelNote[chosen('level') as Level];
    const saves = this.readSaves();
    const buttons = [saves.online, saves.ai, saves.local].filter((saved) => saved !== undefined).map((saved) => {
      const { mode, moves } = saved;
      const name =
        mode.kind === 'ai' ? text.savedAi(mode.level) : mode.kind === 'online' ? text.savedOnline : text.savedLocal;
      const title = document.createElement('b');
      title.textContent = text.resume;
      const detail = document.createElement('span');
      detail.textContent = moves.length ? text.savedMove(name, Math.ceil(moves.length / 2)) : name;
      const button = document.createElement('button');
      button.className = 'choice primary';
      button.append(title, detail);
      button.onclick = (): void => this.resume(saved);
      return button;
    });
    byId('resumes').replaceChildren(...buttons);
  }

  private showPanel(id: 'menu-home' | 'menu-ai' | 'menu-online'): void {
    for (const panel of ['menu-home', 'menu-ai', 'menu-online']) byId(panel).hidden = panel !== id;
  }

  /** Leaves the table. Unfinished games stay saved. */
  private showMenu(): void {
    this.leave();
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    byId('game').hidden = true;
    byId('menu').hidden = false;
    this.showPanel('menu-home');
    this.drawMenuText();
    this.stage.setInsets({ top: 0, bottom: 0, left: 0, right: 0 });
    this.stage.setShowcase(true);
    void this.runShowcase(this.session);
  }

  /** Replays a famous game behind the menu until something else starts. */
  private async runShowcase(session: number): Promise<void> {
    while (session === this.session) {
      const match = new Match();
      this.stage.markLast(null);
      this.stage.markCheck(null);
      this.stage.setPosition(match.pieces(), true);
      if (reducedMotion()) return;
      await pause(2200);
      for (const uci of IMMORTAL_GAME) {
        if (session !== this.session) return;
        await this.stage.playMove(match.play(uci));
        await pause(1100);
      }
      await pause(3500);
    }
  }

  /** Stops everything tied to the current game. */
  private leave(): void {
    this.session++;
    this.ai.cancel();
    if (this.mode?.kind === 'online') this.mode.room.close();
    this.mode = null;
    this.hinting = this.aiDown = false;
    this.resetTable();
  }

  /** Forgets animations, choices and dialogs that belong to the previous board. */
  private resetTable(): void {
    this.busy = this.choosing = this.resultReady = false;
    this.selected = null;
    this.queue = Promise.resolve();
    this.queued = 0;
    for (const dialog of document.querySelectorAll('dialog')) if (dialog.open) dialog.close();
  }

  // ----- Starting -----

  private begin(mode: Mode, moves: readonly string[] = [], resigned: Color | null = null): void {
    this.leave();
    this.mode = mode;
    this.match.current = Match.from(moves);
    if (resigned) this.game.resign(resigned);
    this.facing = mode.kind === 'ai' ? mode.human : mode.kind === 'online' ? (mode.room.color ?? 'w') : this.game.turn;
    byId('menu').hidden = true;
    byId('game').hidden = false;
    byId('undo').hidden = byId('hint').hidden = mode.kind === 'online';
    this.stage.setShowcase(false);
    this.stage.setPosition(this.game.pieces(), true);
    this.stage.markLast(this.game.last ?? null);
    this.render();
    this.measure();
    this.stage.setView(this.facing, 'player');
    this.drawTools();
    this.save();
    this.afterMove();
  }

  /** Tells the stage how much room the panels leave for the board. */
  private measure(): void {
    const top = byId('top-bar').getBoundingClientRect();
    const bottom = byId('bottom-bar').getBoundingClientRect();
    this.stage.setInsets(
      matchMedia(BESIDE).matches
        ? { top: 0, bottom: 0, left: bottom.right, right: 0 }
        : { top: top.bottom, bottom: innerHeight - bottom.top, left: 0, right: 0 },
    );
  }

  private resume(saved: SavedGame): void {
    if (saved.mode.kind === 'online') this.openRoom(Room.join(saved.mode.secret));
    else this.begin(saved.mode, saved.moves);
  }

  /** The same players again, with colours swapped against the computer. */
  private again(): void {
    if (!this.mode) return;
    if (this.mode.kind === 'online') {
      const { room } = this.mode;
      room.requestRematch();
      // If the friend had already asked, the new game has begun by now.
      if (room.state.rematch) {
        byId<HTMLDialogElement>('result').close();
        toast(t().rematchSent);
      }
    } else if (this.mode.kind === 'ai') this.begin({ ...this.mode, human: other(this.mode.human) });
    else this.begin({ kind: 'local' });
  }

  /** Stores the game for the menu, or clears its place once it is over. */
  private save(): void {
    if (!this.mode) return;
    const saves = this.readSaves();
    const { kind } = this.mode;
    if (this.mode.kind === 'online') {
      const { state, secret } = this.mode.room;
      // Only games you hold a seat in are yours to continue.
      const seated = state.synced && state.role !== 'watcher' && !state.closed;
      if (!seated && (saves.online?.mode.kind !== 'online' || saves.online.mode.secret !== secret)) return;
      if (seated && this.game.outcome().kind === 'playing') {
        saves.online = { mode: { kind: 'online', secret }, moves: this.game.moves };
      } else delete saves.online;
    } else {
      const playing = this.game.outcome().kind === 'playing';
      // JSON leaves undefined out, which clears the place.
      saves[kind] = playing ? { mode: this.mode, moves: this.game.moves } : undefined;
    }
    storage.set(SAVE_KEY, JSON.stringify(saves));
  }

  /** Reads the saved games, dropping any that no longer make sense. */
  private readSaves(): SavedGames {
    try {
      const stored = JSON.parse(storage.get(SAVE_KEY) ?? '{}') as SavedGames | SavedGame;
      // The first release kept a single game.
      const saves: SavedGames = 'mode' in stored ? { [stored.mode.kind]: stored } : stored;
      const sound = Object.entries(saves).filter(([, saved]) => isPlayable(saved.moves));
      return Object.fromEntries(sound) as SavedGames;
    } catch {
      storage.remove(SAVE_KEY);
      return {};
    }
  }

  // ----- Online -----

  /** Joins from an invite link. Returns false if the address is not one. */
  private openLink(): boolean {
    const secret = new URLSearchParams(location.hash.slice(1)).get('join');
    if (!secret) return false;
    if (!isSecret(secret)) {
      toast(t().badLink);
      return false;
    }
    if (this.mode?.kind === 'online' && this.mode.room.secret === secret) return true;
    this.openRoom(Room.join(secret));
    return true;
  }

  private openRoom(room: Room): void {
    const { state } = room;
    this.online = { game: state.game, over: false, role: state.role };
    this.begin({ kind: 'online', room }, state.moves, state.resigned);
    history.replaceState(null, '', `#join=${room.secret}`);
    room.onState = (next) => this.syncRoom(next);
    room.onPresence = () => {
      this.render();
      this.drawInviteStatus();
    };
    room.onVisitor = (id) => void this.offerSeat(room, id);
    if (this.isInviting) void this.showInvite(room);
    this.render();
    room.start().catch(() => toast(t().onlineFailed));
  }

  /** True while the host still has nobody to play against. */
  private get isInviting(): boolean {
    if (this.mode?.kind !== 'online') return false;
    const { role, guest } = this.mode.room.state;
    return role === 'host' && guest === null;
  }

  private cancelInvite(): void {
    if (this.mode?.kind !== 'online') return;
    const { room } = this.mode;
    const saves = this.readSaves();
    delete saves.online;
    storage.set(SAVE_KEY, JSON.stringify(saves));
    // Detached first, because leaving would cut the farewell message short.
    this.mode = null;
    void room.cancel();
    this.showMenu();
  }

  private drawInviteStatus(): void {
    if (this.mode?.kind !== 'online') return;
    const { failing } = this.mode.room.presence;
    byId('invite-status').classList.toggle('failing', failing);
    byId('invite-text').textContent = failing ? t().cannotConnect : t().waitingFriend;
  }

  /**
   * Asks the host about someone who opened the link while the friend is away.
   * It is often the friend, back in a different browser.
   */
  private async offerSeat(room: Room, visitor: string): Promise<void> {
    if (this.declined.has(visitor) || this.choosing || document.querySelector('dialog[open]')) return;
    const { visitorTitle, visitorText, visitorAccept, visitorDecline } = t();
    const accepted = await askConfirm(visitorTitle, visitorText, visitorAccept, visitorDecline);
    if (this.mode?.kind !== 'online' || this.mode.room !== room) return;
    // The friend may have come back while the question was open.
    if (accepted && !room.presence.peerOnline) room.seat(visitor);
    else this.declined.add(visitor);
  }

  private async showInvite(room: Room): Promise<void> {
    this.drawInviteStatus();
    byId('invite-link').textContent = room.link;
    byId('share-link').hidden = !('share' in navigator);
    byId<HTMLDialogElement>('invite').showModal();
    await QRCode.toCanvas(byId<HTMLCanvasElement>('qr'), room.link, {
      width: 368,
      margin: 2,
      color: { dark: '#13241e', light: '#f3ead8' },
    });
    byId('qr').removeAttribute('style');
  }

  private async copyLink(): Promise<void> {
    if (this.mode?.kind !== 'online') return;
    try {
      await navigator.clipboard.writeText(this.mode.room.link);
      byId('copy-link').textContent = t().copied;
      await pause(1800);
      byId('copy-link').textContent = t().fixed.copyLink;
    } catch {
      getSelection()?.selectAllChildren(byId('invite-link'));
    }
  }

  private async shareLink(): Promise<void> {
    if (this.mode?.kind !== 'online') return;
    try {
      await navigator.share({ title: 'Gambit', text: t().shareText, url: this.mode.room.link });
    } catch {
      // The person closed the share sheet.
    }
  }

  /** Applies whatever changed in the shared state, from either side. */
  private syncRoom(state: RoomState): void {
    if (this.mode?.kind !== 'online') return;
    const { room } = this.mode;
    const invite = byId<HTMLDialogElement>('invite');
    if (state.guest && invite.open) {
      invite.close();
      toast(t().friendJoined);
    }
    const roleChanged = state.role !== this.online.role;
    if (roleChanged) toast(state.role === 'watcher' ? t().watchingTitle : t().seated);
    const color = room.color ?? 'w';
    const history = this.game.moves;
    const continues = state.game === this.online.game && history.every((move, i) => move === state.moves[i]);
    if (!continues) {
      // A new game, or a first sync that does not extend what is on the board.
      const fresh = state.game !== this.online.game;
      this.online = { game: state.game, over: false, role: state.role };
      this.session++;
      this.resetTable();
      this.match.current = Match.from(state.moves);
      this.stage.setPosition(this.game.pieces(), true);
      this.stage.markLast(this.game.last ?? null);
      if (fresh) toast(t().newGame(room.color));
    }
    this.online.role = state.role;
    if (color !== this.facing && (roleChanged || state.moves.length <= 1)) {
      this.facing = color;
      this.stage.setView(color);
    }
    for (const uci of state.moves.slice(this.game.moves.length)) this.enqueue(this.game.play(uci));
    if (state.resigned && this.game.outcome().kind === 'playing') this.game.resign(state.resigned);
    if (this.selected && !this.mover) this.clearSelection();
    if (state.peerRematch && !state.rematch && this.resultReady) this.showResult();
    this.save();
    this.afterMove();
  }

  // ----- Playing -----

  /** The colour allowed to move on this device right now, if any. */
  private get mover(): Color | null {
    if (!this.mode || this.game.outcome().kind !== 'playing') return null;
    const { turn } = this.game;
    if (this.mode.kind === 'local') return turn;
    if (this.mode.kind === 'ai') return this.mode.human === turn ? turn : null;
    const { state, color } = this.mode.room;
    return state.synced && !state.closed && color === turn ? turn : null;
  }

  private async tap(square: Square | null): Promise<void> {
    if (!this.mode || this.busy || this.choosing) return;
    const from = this.selected;
    const target = from && square ? this.game.targets(from).find((t) => t.to === square) : undefined;
    if (from && square && target) {
      let promotion: PieceSymbol | null = null;
      if (target.promotes) {
        const { session } = this;
        this.choosing = true;
        promotion = await askPromotion(this.game.turn);
        if (session !== this.session) return;
        this.choosing = false;
        // The friend may have resigned while the choice was open.
        if (!promotion || !this.mover) return;
      }
      this.commit(from + square + (promotion ?? ''));
      return;
    }
    const piece = square ? this.game.pieceAt(square) : undefined;
    if (!square || !piece || square === from) {
      this.clearSelection();
      return;
    }
    if (piece.color !== this.mover) {
      this.clearSelection();
      if (this.mover) {
        const { title, detail } = t().notYours(piece.type, piece.color, this.mover);
        renderCaption(title, detail);
      } else if (this.isWatching) renderCaption(t().watchingTitle, t().watchingNote);
      return;
    }
    this.selected = square;
    const targets = this.game.targets(square);
    this.stage.select(square, targets);
    if (!targets.length) this.stage.refuse(square);
    this.sound.select();
    this.describeSelection(square);
  }

  private describeSelection(square: Square): void {
    const { title, detail } = this.game.explain(square);
    renderCaption(title, detail, this.game.targets(square));
  }

  private get isWatching(): boolean {
    return this.mode?.kind === 'online' && this.mode.room.state.role === 'watcher';
  }

  private clearSelection(): void {
    this.selected = null;
    this.stage.deselect();
    this.describeTurn();
  }

  /** Plays a move made on this device. */
  private commit(uci: string): void {
    this.selected = null;
    this.cancelHint();
    const played = this.game.play(uci);
    this.enqueue(played);
    // The room calls back into syncRoom, which finds the move already played.
    if (this.mode?.kind === 'online') this.mode.room.move(uci);
    else this.afterMove();
    this.save();
  }

  /** Lines a move up for animation, then refreshes what depends on it. */
  private enqueue(played: Played): void {
    const { session } = this;
    this.busy = true;
    this.queued++;
    this.queue = this.queue.then(async () => {
      if (session !== this.session) return;
      await this.stage.playMove(played);
      if (session !== this.session) return;
      this.queued--;
      this.busy = this.queued > 0;
      if (!this.busy) this.settle();
    });
  }

  /** After the last animation: check light, sounds, turning the board. */
  private settle(): void {
    const outcome = this.game.outcome();
    const inCheck = outcome.kind === 'playing' && outcome.check;
    this.stage.markCheck(inCheck ? this.game.kingSquare(this.game.turn) : null);
    if (inCheck) this.sound.check();
    if (this.mode?.kind === 'local' && outcome.kind === 'playing' && this.facing !== this.game.turn) {
      this.facing = this.game.turn;
      this.stage.setView(this.facing);
      this.render();
    }
  }

  /** Decides what happens next: the end, the computer's turn, or yours. */
  private afterMove(): void {
    this.render();
    const outcome = this.game.outcome();
    if (outcome.kind !== 'playing') void this.end();
    else if (!this.busy) this.settle();
    if (this.mode?.kind === 'ai' && outcome.kind === 'playing' && this.game.turn !== this.mode.human) {
      void this.computerMove(this.mode.level);
    }
  }

  private async computerMove(level: Level): Promise<void> {
    const { session } = this;
    this.aiDown = false;
    let result: SearchResult | null;
    try {
      [result] = await Promise.all([this.ai.think(this.game.moves, level), this.queue.then(() => pause(450))]);
    } catch {
      if (session !== this.session) return;
      this.aiDown = true;
      this.render();
      return;
    }
    if (session !== this.session || !result) return;
    this.enqueue(this.game.play(result.move));
    this.save();
    this.afterMove();
  }

  private undo(): void {
    if (!this.mode || this.mode.kind === 'online' || this.choosing) return;
    const human = this.mode.kind === 'ai' ? this.mode.human : null;
    if (!this.game.moves.length || this.busy) return;
    this.session++;
    this.ai.cancel();
    this.resetTable();
    const undone: Played[] = [];
    do {
      const move = this.game.undo();
      if (move) undone.push(move);
    } while (human && this.game.turn !== human && this.game.moves.length);
    const { session } = this;
    this.busy = true;
    this.queue = (async (): Promise<void> => {
      for (const move of undone) {
        await this.stage.undoMove(move);
        if (session !== this.session) return;
      }
      this.busy = false;
      this.queued = 0;
      // A toppled king is only a pose; rebuild so everything stands again.
      this.stage.setPosition(this.game.pieces());
      this.stage.markLast(this.game.last ?? null);
      this.afterMove();
    })();
    this.save();
    this.render();
  }

  /** Asks the computer for a good move and explains it. */
  private async hint(): Promise<void> {
    if (!this.mover || this.busy || this.hinting) return;
    const { session } = this;
    const count = this.game.moves.length;
    this.clearSelection();
    this.hinting = true;
    byId('hint').classList.add('busy');
    renderCaption(t().hintBusy, t().hintBusyNote);
    const result = await this.ai.think(this.game.moves, 'hard').catch(() => undefined);
    byId('hint').classList.remove('busy');
    this.hinting = false;
    if (result === undefined && session === this.session) renderCaption(t().aiFailed, t().aiFailedNote);
    if (!result || session !== this.session || count !== this.game.moves.length || this.selected) return;
    this.stage.showHint(result.move.slice(0, 2) as Square, result.move.slice(2, 4) as Square);
    renderCaption(t().hintTitle, this.game.describe(result.move));
  }

  private cancelHint(): void {
    if (this.hinting) this.ai.cancel();
  }

  private async resign(): Promise<void> {
    if (!this.mode || this.game.outcome().kind !== 'playing') return;
    const { session } = this;
    const { resignTitle, resignText, resignAction } = t();
    if (!(await askConfirm(resignTitle, resignText, resignAction)) || session !== this.session) return;
    // The friend may have resigned or finished the game while this was open.
    if (this.game.outcome().kind !== 'playing') return;
    if (this.mode.kind === 'online') {
      this.mode.room.resign();
      return;
    }
    this.ai.cancel();
    this.game.resign(this.mode.kind === 'ai' ? this.mode.human : this.game.turn);
    this.save();
    this.afterMove();
  }

  /** Topples the king and shows the result, once per game. */
  private async end(): Promise<void> {
    if (this.online.over && this.mode?.kind === 'online') return;
    this.online.over = true;
    const { session } = this;
    await this.queue;
    if (session !== this.session || !this.mode) return;
    const outcome = this.game.outcome();
    if (outcome.kind === 'playing') return;
    if (outcome.kind === 'won') {
      const loser = other(outcome.winner);
      const won = this.me === null || this.me === outcome.winner;
      this.stage.markCheck(this.game.kingSquare(loser));
      this.sound.end(won);
      await this.stage.finish(this.game.kingSquare(loser), won);
    } else this.sound.end(false);
    await pause(900);
    if (session !== this.session) return;
    this.resultReady = true;
    this.render();
    this.showResult();
  }

  /** The one colour this device plays, or null when it plays both or neither. */
  private get me(): Color | null {
    if (this.mode?.kind === 'ai') return this.mode.human;
    return this.mode?.kind === 'online' ? this.mode.room.color : null;
  }

  /** Opens the result, or refreshes it when the friend asks for a rematch. */
  private showResult(): void {
    const outcome = this.game.outcome();
    if (!this.mode || outcome.kind === 'playing') return;
    const words = t();
    let title = words.drawTitle;
    let text = outcome.kind === 'draw' ? words.draw[outcome.reason] : '';
    if (outcome.kind === 'won') {
      const { me } = this;
      const loser = other(outcome.winner);
      title = me === null ? words.sideWins(outcome.winner) : me === outcome.winner ? words.youWin : words.youLose;
      text = outcome.reason === 'checkmate' ? words.mateText(loser) : words.resignedText(loser);
    }
    const asked = this.mode.kind === 'online' && this.mode.room.state.peerRematch;
    byId('result-title').textContent = title;
    byId('result-text').textContent = asked ? words.rematchWanted : text;
    byId('result-again').textContent = asked ? words.rematchAccept : words.fixed.playAgain;
    byId('result-again').hidden = this.isWatching;
    const dialog = byId<HTMLDialogElement>('result');
    if (!dialog.open) dialog.showModal();
  }

  // ----- Interface -----

  private render(): void {
    if (!this.mode) return;
    const taken = this.game.captures();
    const placed = this.game.pieces();
    const worth = (color: Color): number =>
      placed.filter((p) => p.color === color).reduce((sum, p) => sum + POINTS[p.type], 0);
    const playing = this.game.outcome().kind === 'playing';
    for (const color of ['w', 'b'] as const) {
      renderPlayer(color === this.facing ? 'player-bottom' : 'player-top', {
        color,
        name: this.nameOf(color),
        status: this.statusOf(color),
        taken: taken[color],
        lead: worth(color) - worth(other(color)),
        active: playing && this.game.turn === color,
      });
    }
    byId<HTMLButtonElement>('undo').disabled = !this.game.moves.length;
    byId<HTMLButtonElement>('hint').disabled = !this.mover;
    const { mode } = this;
    const alone = mode.kind === 'online' && (!mode.room.color || !mode.room.state.guest || mode.room.state.closed);
    const waiting = mode.kind === 'online' && mode.room.state.rematch;
    // Once the game is over, the same button asks for a rematch.
    byId<HTMLButtonElement>('resign').disabled = alone || (!playing && (waiting || !this.resultReady));
    this.drawTools();
    if (!this.selected) this.describeTurn();
  }

  /** Who plays a colour, from this device's point of view. */
  private actorOf(color: Color): Actor {
    if (this.mode?.kind === 'ai') return color === this.mode.human ? 'you' : 'computer';
    if (this.mode?.kind === 'online' && this.mode.room.color) return color === this.mode.room.color ? 'you' : 'friend';
    return 'side';
  }

  private nameOf(color: Color): string {
    const actor = this.actorOf(color);
    return actor === 'side' ? t().color[color] : t()[actor];
  }

  private statusOf(color: Color): string {
    const text = t();
    if (this.mode?.kind === 'ai' && color !== this.mode.human) {
      const thinking = !this.aiDown && this.game.turn === color && this.game.outcome().kind === 'playing';
      return thinking ? text.thinking : text.level[this.mode.level];
    }
    if (this.mode?.kind !== 'online') return '';
    const { room } = this.mode;
    if (color === room.color) {
      return room.presence.connected ? '' : room.presence.failing ? text.offline : text.connecting;
    }
    if (!room.color || !room.state.guest) return '';
    return room.presence.peerOnline ? text.online : text.away;
  }

  /** Default caption: whose turn it is, and what just happened. */
  private describeTurn(): void {
    if (!this.mode) return;
    const text = t();
    const outcome = this.game.outcome();
    if (outcome.kind === 'won') {
      const reason = outcome.reason === 'checkmate' ? text.byMate : text.byResignation;
      return renderCaption(text.sideWins(outcome.winner), reason);
    }
    if (outcome.kind === 'draw') return renderCaption(text.drawTitle, text.draw[outcome.reason]);
    if (this.aiDown) return renderCaption(text.aiFailed, text.aiFailedNote);
    if (this.mode.kind === 'online') {
      const { state, presence } = this.mode.room;
      if (state.closed) return renderCaption(text.inviteClosed, text.inviteClosedNote);
      if (!state.synced) return renderCaption(text.joining, presence.failing ? text.cannotConnect : text.joiningNote);
    }
    const { last, turn } = this.game;
    const actor = this.actorOf(turn);
    const whose = actor === 'you' ? text.yourTurn : text.toMove(actor, turn);
    const title = this.isWatching ? text.watching(whose) : whose;
    if (outcome.check) return renderCaption(text.withCheck(title), text.checkNote);
    const opening = this.mover ? text.tapToSee : text.whiteStarts;
    renderCaption(title, last ? this.recount(last) : opening);
  }

  /** Puts the last move into words. */
  private recount(move: Played): string {
    return t().recount({
      actor: this.actorOf(move.color),
      color: move.color,
      piece: move.piece,
      to: move.to,
      captured: move.captured?.type,
      promotion: move.promotion,
      castled: move.rook !== undefined,
    });
  }
}
