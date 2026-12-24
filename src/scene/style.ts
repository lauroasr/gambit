import { storage } from '../storage';

/** How the table looks. Each device chooses its own, but a guest starts with the host's witchcraft. */
export type Style = 'classic' | 'magic';

const KEY = 'gambit.style';

export const savedStyle = (): Style => (storage.get(KEY) === 'magic' ? 'magic' : 'classic');
export const saveStyle = (style: Style): void => storage.set(KEY, style);
