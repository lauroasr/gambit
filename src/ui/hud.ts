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
}

const ORDER: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p'];

/** Fills a player's strip: name, turn light, status and captured pieces. */
export function renderPlayer(id: 'player-top' | 'player-bottom', strip: PlayerStrip): void {
  const root = byId(id);
  root.classList.toggle('active', strip.active);
  root.dataset.color = strip.color;
  const name = document.createElement('strong');
  name.textContent = strip.name;
  const status = document.createElement('small');
  status.textContent = strip.status ?? '';
  const taken = document.createElement('span');
  taken.className = `taken ${strip.color === 'w' ? 'dark' : 'light'}`;
  taken.innerHTML = [...strip.taken]
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    .map(pieceIcon)
    .join('');
  if (strip.lead > 0) taken.insertAdjacentHTML('beforeend', `<em>+${strip.lead}</em>`);
  const swatch = document.createElement('i');
  root.replaceChildren(swatch, name, status, taken);
}

/** Explains the current moment. Targets add a key for the marks on the board. */
export function renderCaption(title: string, detail: string, targets: readonly Target[] = []): void {
  const root = byId('caption');
  const heading = document.createElement('b');
  heading.textContent = title;
  const text = document.createElement('span');
  text.textContent = detail;
  root.replaceChildren(heading, text);
  if (!targets.length) return;
  const captures = targets.filter((t) => t.kind === 'capture').length;
  const risky = targets.filter((t) => t.risky).length;
  const moves = targets.length - captures;
  const key = document.createElement('p');
  key.className = 'key';
  const labels = t().key;
  if (moves) key.insertAdjacentHTML('beforeend', `<span><i class="dot"></i>${labels.move}</span>`);
  if (captures) key.insertAdjacentHTML('beforeend', `<span><i class="ring"></i>${labels.capture}</span>`);
  if (risky) key.insertAdjacentHTML('beforeend', `<span><i class="tri"></i>${labels.risky}</span>`);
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

/** Asks before something that cannot be taken back. */
export function askConfirm(title: string, text: string, action: string, decline = t().fixed.keepPlaying): Promise<boolean> {
  const dialog = byId<HTMLDialogElement>('confirm');
  byId('confirm-title').textContent = title;
  byId('confirm-text').textContent = text;
  byId('confirm-yes').textContent = action;
  byId('confirm-no').textContent = decline;
  return new Promise((resolve) => {
    let yes = false;
    byId('confirm-yes').onclick = (): void => {
      yes = true;
      dialog.close();
    };
    byId('confirm-no').onclick = (): void => dialog.close();
    dialog.onclose = (): void => resolve(yes);
    dialog.showModal();
  });
}
