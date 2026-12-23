import '@fontsource/marcellus';
import '@fontsource-variable/figtree';
import './ui/style.css';
import { App } from './app';
import { applyLang, detectLang, t } from './i18n';

/** Whether this browser can draw 3D at all. */
const hasWebgl = (): boolean => document.createElement('canvas').getContext('webgl2') !== null;

/** Starts the game, or says plainly why it cannot. */
function start(): void {
  applyLang(detectLang());
  if (hasWebgl()) {
    Object.assign(window, { gambit: new App() });
    return;
  }
  const message = document.createElement('p');
  message.className = 'unsupported';
  message.textContent = t().noWebgl;
  document.body.append(message);
}

// The board letters are painted once, so the font has to be ready first.
void document.fonts.load('32px Marcellus').finally(start);
