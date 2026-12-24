import QRCode from 'qrcode';
import { AiClient } from './ai/client';
import type { Level, SearchResult } from './ai/search';
import { DEFAULT_RULES, type Rules, Stopwatch, fitTimes, formatClock, formatLeft, overtime, spent } from './game/clock';
import { type Color, type Guarded, Match, type PieceSymbol, type Played, type Square, isPlayable, other } from './game/match';
import { IMMORTAL_GAME } from './game/showcase';
import { type Actor, type Lang, applyLang, lang, t } from './i18n';
import { type Role, type RoomState, roomStyle, turnMs } from './net/protocol';
import { CLAIM_AFTER_MS, Room } from './net/room';
import { isSecret } from './net/secret';
import { type Impact, Stage, reducedMotion } from './scene/stage';
import { type Style, saveStyle, savedStyle } from './scene/style';
import { storage } from './storage';
import {
  askConfirm,
  askPromotion,
  byId,
  clearFlash,
  flash,
  renderCaption,
  renderClock,
  renderPlayer,
  renderTurnClock,
  setTool,
  toast,
} from './ui/hud';
import { icon } from './ui/icons';
import { Sound } from './ui/sound';
import { VERSION } from './version';

type Target = ReturnType<Match['targets']>[number];

type Mode =
  | { kind: 'ai'; level: Level; human: Color }
  | { kind: 'local' }
  | { kind: 'online'; room: Room };

interface SavedGame {
  mode: Exclude<Mode, { kind: 'online' }> | { kind: 'online'; secret: string };
  moves: string[];
  /** Missing from saves made before 1.1, as are the next two. Online games keep these in their room. */
  rules?: Rules;
  times?: number[];
  /** Milliseconds already spent on the current turn. */
  elapsed?: number;
}

/** What a game starts from. */
interface Start extends Partial<Omit<SavedGame, 'mode'>> {
  resigned?: Color | null;
  expired?: Color | null;
}

/** At most one unfinished game of each kind. */
type SavedGames = Partial<Record<Mode['kind'], SavedGame>>;

const SAVE_KEY = 'gambit.save';
const RULES_KEY = 'gambit.rules';
const VIBRATION_KEY = 'gambit.vibration';
const SECOND = 1000;
const MINUTE = 60_000;
const LOW_MS = 30_000;
const LAST_SECONDS_MS = 10_000;
/** The same two warnings for the time of a single turn, which is often short. */
const TURN_LOW_MS = 10_000;
const TURN_LAST_SECONDS_MS = 5000;
type Panel = 'menu-home' | 'menu-ai' | 'menu-online' | 'menu-local';
const PANELS: readonly Panel[] = ['menu-home', 'menu-ai', 'menu-online', 'menu-local'];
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
  readonly stage = new Stage(byId<HTMLCanvasElement>('stage'), savedStyle());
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
  private online: { game: number; over: boolean; role: Role; tips: boolean; limit: number; turnLimit: number } = {
    game: 0,
    over: false,
    role: 'host',
    tips: true,
    limit: 0,
    turnLimit: 0,
  };
  /** Visitors the host chose not to seat, so they are asked about once. */
  private readonly declined = new Set<string>();
  /** The ending has played out and the result can be shown. */
  private resultReady = false;
  private aiDown = false;
  /** Animations run one after another even when moves arrive in a burst. */
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  /** Rules and clocks of games on this device. Online games keep theirs in the room. */
  private soloRules: Rules = DEFAULT_RULES;
  private soloTimes: number[] = [];
  private readonly watch = new Stopwatch();
  private vibration = storage.get(VIBRATION_KEY) !== 'off';
  /** The turn already announced, so repeated updates stay quiet. */
  private announced = '';
  private lastTick = 0;

  constructor() {
    this.stage.onTap = (square) => void this.tap(square);
    this.stage.onImpact = (kind) => {
      if (this.mode) this.playImpact(kind);
    };
    this.bind();
    this.bindSettings();
    this.dress(savedStyle());
    window.setInterval(() => this.tick(), 200);
    window.addEventListener('hashchange', () => this.openLink());
    if (!this.openLink()) this.showMenu();
  }

  private get game(): Match {
    return this.match.current;
  }

  // ----- Menu -----

  private bind(): void {
    // iPhones count the end of a touch, not its start, as permission for audio.
    for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
      addEventListener(type, () => this.sound.unlock(), { capture: true });
    }
    addEventListener('click', ({ target }) => {
      // A click on a label is followed by one on its input, so labels are left out.
      if (target instanceof HTMLInputElement || (target instanceof Element && target.closest('button'))) this.sound.tap();
    });
    addEventListener('pagehide', () => this.save());
    document.addEventListener('visibilitychange', () => {
      this.runWatch();
      if (document.hidden) this.save();
      else this.sound.wake();
    });
    addEventListener('resize', () => {
      if (this.mode) this.measure();
    });
    byId('go-ai').onclick = (): void => this.showPanel('menu-ai');
    byId('go-online').onclick = (): void => this.showPanel('menu-online');
    byId('go-local').onclick = (): void => this.showPanel('menu-local');
    for (const back of document.querySelectorAll<HTMLElement>('[data-home]')) {
      back.onclick = (): void => this.showPanel('menu-home');
    }
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="level"]')) {
      input.onchange = (): void => this.drawMenuText();
    }
    byId('start-ai').onclick = (): void => {
      const mode: Mode = { kind: 'ai', level: chosen('level') as Level, human: chosenColor('ai-color') };
      this.begin(mode, { rules: this.chosenRules() });
    };
    byId('start-online').onclick = (): void => this.openRoom(Room.create(chosenColor('online-color'), this.chosenRules(), savedStyle()));
    byId('start-local').onclick = (): void => this.begin({ kind: 'local' }, { rules: this.chosenRules() });

    byId('to-menu').innerHTML = icon('menu');
    byId('to-menu').onclick = (): void => this.showMenu();
    byId('sound').onclick = (): void => this.setSound(!this.sound.enabled);
    this.drawSound();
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

  /** Wires the settings, both in the menu and in the dialog. */
  private bindSettings(): void {
    const rules = this.readRules();
    for (const [name, value] of [['limit', rules.limit / MINUTE], ['turn-limit', rules.turnLimit / SECOND]] as const) {
      const input = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
      (input ?? (document.querySelector(`input[name="${name}"]`) as HTMLInputElement)).checked = true;
    }
    byId<HTMLInputElement>('rule-tips').checked = rules.tips;
    byId('rules').onchange = (): void => {
      storage.set(RULES_KEY, JSON.stringify(this.chosenRules()));
      this.drawMenuText();
    };
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="lang"], input[name="lang-set"]')) {
      input.onchange = (): void => this.changeLang(input.value as Lang);
    }
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="style"], input[name="style-set"]')) {
      input.onchange = (): void => this.chooseStyle(input.value as Style);
    }
    const dialog = byId<HTMLDialogElement>('settings');
    for (const button of document.querySelectorAll<HTMLElement>('[data-settings]')) {
      button.innerHTML = icon('settings');
      button.onclick = (): void => {
        this.drawSettings();
        dialog.showModal();
      };
    }
    byId('settings-done').onclick = (): void => dialog.close();
    byId<HTMLInputElement>('set-sound').onchange = (event): void => this.setSound((event.target as HTMLInputElement).checked);
    byId('vibration-row').hidden = !('vibrate' in navigator);
    byId<HTMLInputElement>('set-vibration').onchange = (event): void => {
      this.vibration = (event.target as HTMLInputElement).checked;
      storage.set(VIBRATION_KEY, this.vibration ? 'on' : 'off');
      this.buzz([35, 60, 35]);
    };
    byId<HTMLInputElement>('set-tips').onchange = (event): void => this.setTips((event.target as HTMLInputElement).checked);
    for (const id of ['version', 'settings-version']) byId(id).textContent = `Gambit v${VERSION}`;
  }

  /** Shows the current choices in the menu and in the settings dialog. */
  private drawSettings(): void {
    const { style } = this.sound;
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name^="lang"]')) input.checked = input.value === lang();
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name^="style"]')) input.checked = input.value === style;
    byId<HTMLInputElement>('set-sound').checked = this.sound.enabled;
    byId<HTMLInputElement>('set-vibration').checked = this.vibration;
    byId('tips-row').hidden = !this.mode;
    byId<HTMLInputElement>('set-tips').checked = this.rules.tips;
    byId<HTMLInputElement>('set-tips').disabled = !this.isOwner;
    byId('tips-note').textContent = this.isOwner ? t().fixed.tipsNote : t().fixed.tipsOwner;
  }

  private drawSound(): void {
    byId('sound').innerHTML = icon(this.sound.enabled ? 'soundOn' : 'soundOff');
    byId('sound').setAttribute('aria-pressed', String(this.sound.enabled));
  }

  private setSound(on: boolean): void {
    this.sound.setEnabled(on);
    this.drawSound();
  }

  /** Changes the look because the player asked for it, and remembers it. */
  private chooseStyle(style: Style): void {
    saveStyle(style);
    // The room answers through syncRoom, but only if this changes anything.
    if (this.mode?.kind === 'online') this.mode.room.setStyle(style);
    else {
      // The choice also counts for an online game that is waiting to be continued.
      const waiting = this.readSaves().online?.mode;
      if (waiting?.kind === 'online') Room.rememberStyle(waiting.secret, style);
    }
    this.refreshStyle();
  }

  /** Puts on the look that belongs to the menu or to the current game. */
  private refreshStyle(): void {
    const saved = savedStyle();
    const style = this.mode?.kind === 'online' ? roomStyle(this.mode.room.state, saved) : saved;
    if (style !== this.sound.style) this.dress(style);
  }

  /** Switches the look of the table, in the menu or during a game. */
  private dress(style: Style): void {
    this.sound.style = style;
    document.documentElement.dataset.style = style;
    const ground = getComputedStyle(document.documentElement).getPropertyValue('--ground').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ground);
    this.drawSettings();
    if (!this.mode) {
      this.stage.setStyle(style);
      return;
    }
    // Moves still being animated finish in the old style first.
    // By then the look may have changed again, so it is read afresh.
    this.queue = this.queue.then(() => this.stage.setStyle(this.sound.style));
    this.clearSelection();
  }

  /** True for whoever created the game, who decides its rules. */
  private get isOwner(): boolean {
    return this.mode?.kind !== 'online' || this.mode.room.state.role === 'host';
  }

  private setTips(tips: boolean): void {
    if (!this.mode || !this.isOwner) return;
    if (this.mode.kind === 'online') this.mode.room.setTips(tips);
    else this.soloRules = { ...this.soloRules, tips };
    this.save();
    if (this.selected) this.showSelection(this.selected);
  }

  private chosenRules(): Rules {
    const turnLimit = Number(chosen('turn-limit')) * SECOND;
    return { limit: Number(chosen('limit')) * MINUTE, turnLimit, tips: byId<HTMLInputElement>('rule-tips').checked };
  }

  /** The rules picked last time, as a starting point for the next game. */
  private readRules(): Rules {
    try {
      return { ...DEFAULT_RULES, ...(JSON.parse(storage.get(RULES_KEY) ?? '{}') as Partial<Rules>) };
    } catch {
      return DEFAULT_RULES;
    }
  }

  private playImpact(kind: Impact): void {
    if (kind === 'spell' || kind === 'fire') this.sound.spell(kind === 'fire');
    else this.sound[kind]();
    if (kind === 'capture') this.buzz([18, 30, 24]);
    else if (kind === 'move') this.buzz(10);
  }

  /** Vibrates, where the device can. iPhones offer no way for a page to do so. */
  private buzz(pattern: number | number[]): void {
    if (this.vibration) navigator.vibrate?.(pattern);
  }

  private facing: Color = 'w';

  /** Switches language in place, during a game too. */
  private changeLang(next: Lang): void {
    applyLang(next);
    this.drawMenuText();
    this.drawTools();
    this.render();
    this.drawSettings();
    if (this.selected) this.describeSelection(this.selected);
  }

  private drawTools(): void {
    const { tools } = t();
    const over = this.mode !== null && this.game.outcome().kind !== 'playing';
    setTool('undo', 'undo', tools.undo);
    setTool('hint', 'hint', tools.hint);
    setTool('view', 'view', this.stage.currentView === 'top' ? tools.threeD : tools.top);
    setTool('flip', 'flip', tools.turn);
    setTool('resign', over ? 'rematch' : 'resign', over ? tools.rematch : tools.resign);
  }

  /** Fills the menu text that depends on choices or on saved games. */
  private drawMenuText(): void {
    this.drawSettings();
    const text = t();
    byId('limit-note').textContent = text.limitNote(Number(chosen('limit')));
    byId('turn-note').textContent = text.turnNote(Number(chosen('turn-limit')));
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

  private showPanel(id: Panel): void {
    for (const panel of PANELS) byId(panel).hidden = panel !== id;
    byId(id).querySelector('.row')?.before(byId('rules'));
  }

  /** Leaves the table. Unfinished games stay saved. */
  private showMenu(): void {
    this.leave();
    this.refreshStyle();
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
    // Keeps the time spent on a turn that is left unfinished.
    if (this.mode && this.mode.kind !== 'online') this.save();
    this.session++;
    this.ai.cancel();
    if (this.mode?.kind === 'online') this.mode.room.close();
    this.mode = null;
    this.hinting = this.aiDown = false;
    this.watch.run(false);
    this.stage.setTurn(null);
    document.title = t().fixed.pageTitle;
    this.resetTable();
  }

  /** Forgets animations, choices and dialogs that belong to the previous board. */
  private resetTable(): void {
    this.busy = this.choosing = this.resultReady = false;
    this.selected = null;
    this.queue = Promise.resolve();
    this.queued = 0;
    this.announced = '';
    clearFlash();
    for (const dialog of document.querySelectorAll('dialog')) if (dialog.open) dialog.close();
  }

  // ----- Starting -----

  private begin(mode: Mode, start: Start = {}): void {
    const { moves = [], resigned, expired, rules, times, elapsed } = start;
    this.leave();
    this.mode = mode;
    this.match.current = Match.from(moves);
    if (resigned) this.game.resign(resigned);
    if (expired) this.game.expire(expired);
    this.soloRules = { ...DEFAULT_RULES, ...rules };
    this.soloTimes = fitTimes(times, moves.length);
    this.watch.reset(elapsed);
    this.facing = mode.kind === 'ai' ? mode.human : mode.kind === 'online' ? (mode.room.color ?? 'w') : this.game.turn;
    byId('menu').hidden = true;
    byId('game').hidden = false;
    byId('undo').hidden = byId('hint').hidden = mode.kind === 'online';
    this.refreshStyle();
    this.stage.setStyle(this.sound.style);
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
    else this.begin(saved.mode, saved);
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
    } else if (this.mode.kind === 'ai') {
      this.begin({ ...this.mode, human: other(this.mode.human) }, { rules: this.soloRules });
    } else this.begin({ kind: 'local' }, { rules: this.soloRules });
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
      saves[kind] = playing
        ? {
            mode: this.mode,
            moves: this.game.moves,
            rules: this.soloRules,
            times: this.soloTimes,
            elapsed: Math.round(this.turnMs),
          }
        : undefined;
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
    // The host may have changed the look in the menu since.
    if (room.state.role === 'host') room.setStyle(savedStyle());
    const { state } = room;
    const { game, role, tips, limit, turnLimit } = state;
    this.online = { game, over: false, role, tips, limit, turnLimit };
    this.begin({ kind: 'online', room }, state);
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
    if (accepted === null) return;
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
      this.sound.join();
    }
    const roleChanged = state.role !== this.online.role;
    if (roleChanged) toast(state.role === 'watcher' ? t().watchingTitle : t().seated);
    const color = room.color ?? 'w';
    const history = this.game.moves;
    const before = this.game.outcome();
    // A move made in time may arrive after we took the game for lost on time. And a
    // resignation that crossed the end of the time counts first, on both sides.
    const revised = before.kind !== 'playing' && before.reason === 'time' && (!state.expired || state.resigned !== null);
    const continues =
      !revised && state.game === this.online.game && history.every((move, i) => move === state.moves[i]);
    if (!continues) {
      // A new game, or a first sync that does not extend what is on the board.
      const fresh = state.game !== this.online.game;
      this.online = { ...this.online, game: state.game, over: false };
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
    if (state.expired && this.game.outcome().kind === 'playing') this.game.expire(state.expired);
    if (this.selected && !this.mover) this.clearSelection();
    if (this.selected && state.tips !== this.online.tips) this.showSelection(this.selected);
    if (this.online.limit && !state.limit && this.isOwner) toast(t().limitLifted);
    else if (this.online.turnLimit && !state.turnLimit && this.isOwner) toast(t().turnLimitLifted);
    this.online.tips = state.tips;
    this.online.limit = state.limit;
    this.online.turnLimit = state.turnLimit;
    this.refreshStyle();
    // The settings may be open here while the host changes them.
    this.drawSettings();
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
    const target = from && square ? this.targetsOf(from).find((t) => t.to === square) : undefined;
    if (from && square && target) {
      let promotion: PieceSymbol | null = null;
      if (target.promotes) {
        const { session } = this;
        this.choosing = true;
        promotion = await askPromotion(this.game.turn);
        if (session !== this.session) return;
        this.choosing = false;
        // Time may have run out, or the friend may have resigned while the choice was open.
        if (!promotion || !this.mover) return;
      }
      this.commit(from + square + (promotion ?? ''));
      return;
    }
    const guard = from && square ? this.game.guarded(from).find((g) => g.square === square) : undefined;
    if (from && guard) {
      const { title, detail } = t().guardedNote(guard.by.type, guard.by.square);
      renderCaption(title, detail);
      this.sound.refuse();
      this.stage.refuse(from);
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
    this.showSelection(square);
    if (this.targetsOf(square).length) this.sound.select();
    else {
      this.stage.refuse(square);
      this.sound.refuse();
    }
  }

  /** Legal squares for a piece, without the warnings if the owner turned them off. */
  private targetsOf(square: Square): Target[] {
    const targets = this.game.targets(square);
    return this.rules.tips ? targets : targets.map((target) => ({ ...target, risky: false }));
  }

  private showSelection(square: Square): void {
    this.stage.select(square, this.targetsOf(square), this.game.guarded(square).map((g: Guarded) => g.square));
    this.describeSelection(square);
  }

  private describeSelection(square: Square): void {
    const { title, detail } = this.game.explain(square);
    const piece = this.game.pieceAt(square);
    const looks = piece && this.sound.style === 'magic' ? ` · ${t().magicPiece[piece.type]}` : '';
    renderCaption(title + looks, detail, this.targetsOf(square), this.game.guarded(square).length);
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
    // The last moment to notice that the time is already up.
    if (this.checkTime()) return;
    this.selected = null;
    this.cancelHint();
    this.recordTime();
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
    this.runWatch();
    const outcome = this.game.outcome();
    const inCheck = outcome.kind === 'playing' && outcome.check;
    this.stage.markCheck(inCheck ? this.game.kingSquare(this.game.turn) : null);
    this.announce(inCheck);
    if (this.mode?.kind === 'local' && outcome.kind === 'playing' && this.facing !== this.game.turn) {
      this.facing = this.game.turn;
      this.stage.setView(this.facing);
      this.render();
    }
  }

  /** Tells the player that it is their turn, once per turn. */
  private announce(inCheck: boolean): void {
    if (this.isInviting) return;
    const { mover } = this;
    const turn = `${this.game.moves.length}${mover}`;
    if (!this.mode || this.game.outcome().kind !== 'playing' || this.announced === turn) return;
    this.announced = turn;
    if (inCheck) this.sound.check();
    if (!mover || this.mode.kind === 'local') return;
    if (!inCheck) this.sound.turn();
    this.buzz([35, 60, 35]);
    if (!document.querySelector('dialog[open]')) flash(inCheck ? t().withCheck(t().yourTurn) : t().yourTurn);
  }

  /** Decides what happens next: the end, the computer's turn, or yours. */
  private afterMove(): void {
    this.runWatch();
    this.render();
    const outcome = this.game.outcome();
    if (outcome.kind !== 'playing') void this.end();
    else if (!this.busy) this.settle();
    // Hidden pages do not animate, and this is when a sound helps most.
    else if (document.hidden) this.announce(outcome.check);
    if (this.mode?.kind === 'ai' && outcome.kind === 'playing' && this.game.turn !== this.mode.human) {
      void this.computerMove(this.mode.level);
    }
  }

  private async computerMove(level: Level): Promise<void> {
    const { session } = this;
    this.aiDown = false;
    this.runWatch();
    let result: SearchResult | null;
    try {
      [result] = await Promise.all([this.ai.think(this.game.moves, level), this.queue.then(() => pause(450))]);
    } catch {
      if (session !== this.session) return;
      this.aiDown = true;
      this.runWatch();
      this.render();
      return;
    }
    if (session !== this.session || !result || this.checkTime()) return;
    this.recordTime();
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
    this.aiDown = false;
    this.resetTable();
    const undone: Played[] = [];
    do {
      const move = this.game.undo();
      if (move) undone.push(move);
      this.soloTimes.pop();
    } while (human && this.game.turn !== human && this.game.moves.length);
    this.watch.reset();
    this.sound.undo();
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
    this.sound.hint();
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
    // Questions about a game that is over have no use.
    for (const id of ['promotion', 'confirm', 'settings']) byId<HTMLDialogElement>(id).close();
    clearFlash();
    await this.queue;
    if (session !== this.session || !this.mode) return;
    const outcome = this.game.outcome();
    if (outcome.kind === 'playing') return;
    if (outcome.kind === 'won') {
      const loser = other(outcome.winner);
      const won = this.me === null || this.me === outcome.winner;
      this.stage.markCheck(this.game.kingSquare(loser));
      this.sound.end(won ? 'won' : 'lost');
      await this.stage.finish(this.game.kingSquare(loser), won);
    } else this.sound.end('draw');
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
      text = { checkmate: words.mateText, resignation: words.resignedText, time: words.timeText }[outcome.reason](loser);
    }
    text += ` ${words.gameLength(formatClock(this.totalMs))}`;
    const asked = this.mode.kind === 'online' && this.mode.room.state.peerRematch;
    byId('result-title').textContent = title;
    byId('result-text').textContent = asked ? words.rematchWanted : text;
    byId('result-again').textContent = asked ? words.rematchAccept : words.fixed.playAgain;
    byId('result-again').hidden = this.isWatching;
    const dialog = byId<HTMLDialogElement>('result');
    if (!dialog.open) dialog.showModal();
  }

  // ----- Clocks -----

  private get rules(): Rules {
    return this.mode?.kind === 'online' ? this.mode.room.state : this.soloRules;
  }

  private get times(): readonly number[] {
    return this.mode?.kind === 'online' ? this.mode.room.state.times : this.soloTimes;
  }

  /** Time spent on the turn in progress, or on the one the game ended in. */
  private get turnMs(): number {
    const outcome = this.game.outcome();
    // A mate or a draw comes with a move, so no turn is left running.
    const midTurn = outcome.kind === 'playing' || outcome.reason === 'resignation' || outcome.reason === 'time';
    if (!midTurn || !this.game.moves.length) return 0;
    return this.mode?.kind === 'online' ? turnMs(this.mode.room.state) : this.watch.ms;
  }

  private get totalMs(): number {
    return spent(this.times, 'w') + spent(this.times, 'b') + this.turnMs;
  }

  /** Time a side has used so far, including the turn in progress. */
  private used(color: Color): number {
    return spent(this.times, color) + (this.game.turn === color ? this.turnMs : 0);
  }

  /** Clocks on one device start with the first move, and rest while pieces move, the page is hidden or the computer is out of order. */
  private runWatch(): void {
    if (this.mode?.kind === 'online') return;
    const playing = this.mode !== null && this.game.outcome().kind === 'playing';
    this.watch.run(playing && this.game.moves.length > 0 && !this.busy && !this.aiDown && !document.hidden);
  }

  /** Books the turn that is about to end. The room does this itself online. */
  private recordTime(): void {
    if (this.mode?.kind === 'online') return;
    this.soloTimes.push(Math.round(this.turnMs));
    this.watch.reset();
  }

  private tick(): void {
    if (!this.mode) return;
    this.checkTime();
    this.drawClocks();
  }

  /** Ends the game if the side to move has used up its time. Returns true if it did. */
  private checkTime(): boolean {
    if (!this.mode || this.game.outcome().kind !== 'playing') return false;
    const { turn } = this.game;
    const over = overtime(this.rules, spent(this.times, turn), this.turnMs);
    if (this.mode.kind === 'online') {
      const { room } = this.mode;
      if (!room.color || !room.state.synced || room.state.closed) return false;
      const theirs = turn !== room.color;
      if (over < (theirs ? CLAIM_AFTER_MS : 0) || (theirs && !room.upToDate)) return false;
      room.expire(turn);
      return true;
    }
    if (over < 0) return false;
    this.ai.cancel();
    this.game.expire(turn);
    if (this.selected) this.clearSelection();
    this.save();
    this.afterMove();
    return true;
  }

  private drawClocks(): void {
    const { limit, turnLimit } = this.rules;
    const outcome = this.game.outcome();
    const playing = outcome.kind === 'playing';
    // The clock of a turn that ran out stays at zero, to show how the game ended.
    const timed = playing || (outcome.reason === 'time' && this.turnMs >= turnLimit);
    for (const color of ['w', 'b'] as const) {
      const used = this.used(color);
      const left = limit - used;
      const low = limit > 0 && left < LOW_MS;
      const strip = color === this.facing ? 'player-bottom' : 'player-top';
      renderClock(strip, limit ? formatLeft(left) : formatClock(used), low);
      const inTurn = turnLimit > 0 && timed && this.game.turn === color;
      const turnLeft = turnLimit - this.turnMs;
      renderTurnClock(strip, inTurn ? formatLeft(turnLeft) : null, turnLeft < TURN_LOW_MS);
      if (!playing || color !== this.mover) continue;
      // Whichever runs out first is the one worth hearing.
      const ends = [
        ...(limit && left < LAST_SECONDS_MS ? [left] : []),
        ...(inTurn && turnLeft < TURN_LAST_SECONDS_MS ? [turnLeft] : []),
      ];
      if (ends.length) this.countDown(Math.ceil(Math.min(...ends) / 1000));
    }
    byId('total').textContent = formatClock(this.totalMs);
  }

  /** Ticks once for each of the last seconds. */
  private countDown(second: number): void {
    if (second !== this.lastTick) this.sound.tick();
    this.lastTick = second;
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
        yours: this.mover === color && !this.isInviting,
      });
    }
    this.drawClocks();
    this.stage.setTurn(playing ? this.game.turn : null);
    const yours = this.mover !== null && this.mode.kind !== 'local' && !this.isInviting;
    byId('says').classList.toggle('yours', yours);
    document.title = yours ? `● ${t().yourTurn}` : t().fixed.pageTitle;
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
      const reason = { checkmate: text.byMate, resignation: text.byResignation, time: text.byTime }[outcome.reason];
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
    const { limit, turnLimit } = this.rules;
    const opening = [
      this.mover ? text.tapToSee : text.whiteStarts,
      limit ? text.limitNote(limit / MINUTE) : '',
      turnLimit ? text.turnNote(turnLimit / SECOND) : '',
    ].filter(Boolean).join(' ');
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
