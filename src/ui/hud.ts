import type { Color, PieceSymbol } from 'chess.js';
import type { Target } from '../game/match';
import { t } from '../i18n';
import { type IconName, icon, pieceIcon } from './icons';

/** Typed lookup for elements that index.html guarantees. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

export interface PlayerStrip {
  name: string;
  color: Color;
  taken: readonly PieceSymbol[];
  /** Material lead in pawns; shown only when positive. */
  lead: number;
  active: boolean;
  status?: string;
  /** It is this device's player who has to move. */
  yours: boolean;
}

const ORDER: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p'];

/** Fills a player's strip: name, turn light, status and captured pieces. */
export function renderPlayer(id: 'player-top' | 'player-bottom', strip: PlayerStrip): void {
  const root = byId(id);
  root.classList.toggle('active', strip.active);
  root.classList.toggle('yours', strip.yours);
  root.dataset.color = strip.color;
  const name = document.createElement('strong');
  name.textContent = strip.name;
  const status = document.createElement('small');
  status.textContent = strip.status ?? '';
  const taken = document.createElement('span');
  taken.className = `taken ${strip.color === 'w' ? 'dark' : 'light'}${strip.taken.length > 6 ? ' many' : ''}`;
  taken.innerHTML = [...strip.taken]
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    .map(pieceIcon)
    .join('');
  if (strip.lead > 0) taken.insertAdjacentHTML('beforeend', `<em>+${strip.lead}</em>`);
  const swatch = document.createElement('i');
  const who = document.createElement('div');
  who.className = 'who';
  const line = document.createElement('div');
  line.className = 'line';
  line.append(status, taken);
  who.append(name, line);
  // The clock is kept, because it ticks on its own between renders.
  const clock = root.querySelector('time') ?? document.createElement('time');
  const turn = root.querySelector('.turn') ?? document.createElement('span');
  turn.className = 'turn';
  root.replaceChildren(swatch, who, turn, clock);
}

/** Updates a player's clock. `low` warns that the time is almost up. */
export function renderClock(id: 'player-top' | 'player-bottom', text: string, low: boolean): void {
  const clock = byId(id).querySelector('time');
  if (!clock) return;
  if (clock.textContent !== text) clock.textContent = text;
  clock.classList.toggle('low', low);
}

/** Updates the countdown of a single turn. Null hides it. */
export function renderTurnClock(id: 'player-top' | 'player-bottom', text: string | null, low: boolean): void {
  const clock = byId(id).querySelector<HTMLElement>('.turn');
  if (!clock) return;
  clock.hidden = text === null;
  if (text !== null && clock.textContent !== text) clock.textContent = text;
  clock.classList.toggle('low', low);
}

let flashTimer = 0;
/** Shows a large, short-lived message over the board. */
export function flash(message: string): void {
  const element = byId('turn-flash');
  element.textContent = message;
  element.hidden = true;
  // Reading the layout restarts the animation when two follow each other.
  void element.offsetWidth;
  element.hidden = false;
  window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(clearFlash, 1500);
}

export function clearFlash(): void {
  byId('turn-flash').hidden = true;
}

/** Explains the current moment. Targets add a key for the marks on the board. */
export function renderCaption(title: string, detail: string, targets: readonly Target[] = [], guarded = 0): void {
  const root = byId('caption');
  const heading = document.createElement('b');
  heading.textContent = title;
  const text = document.createElement('span');
  text.textContent = detail;
  root.replaceChildren(heading, text);
  if (!targets.length && !guarded) return;
  const captures = targets.filter((t) => t.kind === 'capture').length;
  const risky = targets.filter((t) => t.risky).length;
  const moves = targets.length - captures;
  const key = document.createElement('p');
  key.className = 'key';
  const labels = t().key;
  if (moves) key.insertAdjacentHTML('beforeend', `<span><i class="dot"></i>${labels.move}</span>`);
  if (captures) key.insertAdjacentHTML('beforeend', `<span><i class="ring"></i>${labels.capture}</span>`);
  if (risky) key.insertAdjacentHTML('beforeend', `<span><i class="tri"></i>${labels.risky}</span>`);
  if (guarded) key.insertAdjacentHTML('beforeend', `<span><i class="cross"></i>${labels.guarded}</span>`);
  root.append(key);
}

export function setTool(id: string, name: IconName, label: string): void {
  byId(id).innerHTML = `${icon(name)}<span>${label}</span>`;
}

let toastTimer = 0;
export function toast(message: string): void {
  const element = byId('toast');
  element.textContent = message;
  element.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (element.hidden = true), 3200);
}

/** Asks which piece a pawn becomes. Resolves with null if dismissed. */
export function askPromotion(color: Color): Promise<PieceSymbol | null> {
  const dialog = byId<HTMLDialogElement>('promotion');
  const choices: PieceSymbol[] = ['q', 'r', 'b', 'n'];
  return new Promise((resolve) => {
    let picked: PieceSymbol | null = null;
    const buttons = choices.map((type) => {
      const button = document.createElement('button');
      button.className = color === 'w' ? 'light' : 'dark';
      button.innerHTML = `${pieceIcon(type)}<span>${t().piece[type]}</span>`;
      button.onclick = (): void => {
        picked = type;
        dialog.close();
      };
      return button;
    });
    byId('promote-choices').replaceChildren(...buttons);
    dialog.onclose = (): void => resolve(picked);
    dialog.showModal();
  });
}

/** Asks before something that cannot be taken back. Resolves with null if closed without an answer. */
export function askConfirm(title: string, text: string, action: string, decline = t().fixed.keepPlaying): Promise<boolean | null> {
  const dialog = byId<HTMLDialogElement>('confirm');
  byId('confirm-title').textContent = title;
  byId('confirm-text').textContent = text;
  byId('confirm-yes').textContent = action;
  byId('confirm-no').textContent = decline;
  return new Promise((resolve) => {
    let answer: boolean | null = null;
    byId('confirm-yes').onclick = (): void => {
      answer = true;
      dialog.close();
    };
    byId('confirm-no').onclick = (): void => {
      answer = false;
      dialog.close();
    };
    dialog.onclose = (): void => resolve(answer);
    dialog.showModal();
  });
}
