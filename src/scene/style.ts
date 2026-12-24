import { storage } from '../storage';

/** How the table looks. Each device chooses its own; the game is the same. */
export type Style = 'classic' | 'magic';

const KEY = 'gambit.style';

export const savedStyle = (): Style => (storage.get(KEY) === 'magic' ? 'magic' : 'classic');
export const saveStyle = (style: Style): void => storage.set(KEY, style);
