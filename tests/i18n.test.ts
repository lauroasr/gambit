import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t } from '../src/i18n';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
afterEach(() => setLang('en'));

describe('translations', () => {
  it.each(['en', 'pt'] as const)('%s covers every key used in the page', (language) => {
    setLang(language);
    const keys = [...html.matchAll(/data-i18n(?:-label)?="(\w+)"/g)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(30);
    const fixed: Record<string, string> = t().fixed;
    for (const key of keys) expect(fixed[key], key).toBeTruthy();
  });

  it('retells moves in Portuguese for one player and for a side', () => {
    setLang('pt');
    const base = { color: 'b', piece: 'q', to: 'h4', castled: false } as const;
    expect(t().recount({ ...base, actor: 'you' })).toBe('Você moveu a dama para h4.');
    expect(t().recount({ ...base, actor: 'side', captured: 'r' })).toBe('As pretas capturaram uma torre em h4 com a dama.');
    expect(t().recount({ ...base, actor: 'computer', piece: 'p', promotion: 'n' })).toBe(
      'O computador moveu o peão para h4, que virou um cavalo.',
    );
    expect(t().recount({ ...base, actor: 'friend', castled: true })).toBe('Seu amigo fez o roque.');
  });
});
