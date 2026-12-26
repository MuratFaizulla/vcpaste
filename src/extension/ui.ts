// Small helpers shared by popup, confirm window and options page.

import { MAX_CHARS, charName, fixLookalikes, plural, type CheckResult } from './checks';
import { LAYOUT_CHOICES } from './layout';
import type { Speed } from './script';

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

export function h(tag: string, cls = '', text = ''): HTMLElement {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

export const SPEED_NAMES: Record<Speed, string> = { fast: 'Быстро', normal: 'Обычно', slow: 'Медленно, если теряются буквы' };

export function fillSelect(sel: HTMLSelectElement, items: readonly { id: string; name: string }[], value: string): void {
  sel.replaceChildren(...items.map(i => new Option(i.name, i.id, false, i.id === value)));
}
const RU: Record<string, string> = { us: 'Английская (US)', uk: 'Английская (UK)', de: 'Немецкая', 'de-ch': 'Швейцарская', fr: 'Французская', es: 'Испанская', it: 'Итальянская' };
export const layoutItems = LAYOUT_CHOICES.map(l => ({ id: l.id, name: RU[l.id] ?? l.name }));
export const speedItems = Object.entries(SPEED_NAMES).map(([id, name]) => ({ id, name }));

/** Shows what may go wrong with the text. onFix gets the corrected text. */
export function showChecks(box: HTMLElement, c: CheckResult, text: string, onFix: (t: string) => void, enter = false): void {
  box.replaceChildren();
  if (c.tooLong) box.append(h('div', 'alert danger', `Слишком длинный текст: ${c.chars.toLocaleString('ru')} символов, а можно до ${MAX_CHARS.toLocaleString('ru')}.`));
  if (c.tab) box.append(h('div', 'alert warn', 'В тексте есть Tab. Он перейдёт в следующее поле или дополнит имя в терминале.'));
  if (c.bad.length) {
    const a = h('div', 'alert danger');
    const shown = c.bad.slice(0, 6).map(charName).join(', ') + (c.bad.length > 6 ? ' и другие' : '');
    a.append(h('span', '', `Этих символов нет в раскладке ВМ: ${shown}.`));
    if (c.fixable) {
      const b = h('button', 'link', 'Заменить похожими');
      b.addEventListener('click', () => onFix(fixLookalikes(text)));
      a.append(b);
    }
    box.append(a);
  }
  if (c.danger.length) box.append(h('div', 'alert danger', `Осторожно: команда ${c.danger.join(', ')}.`));
  if (c.lines > 1) {
    box.append(h('div', 'alert warn', `${plural(c.lines, 'строка', 'строки', 'строк')}. В терминале ${enter ? 'каждая строка' : 'каждая строка, кроме последней,'} выполнится сразу.`));
  }
}
