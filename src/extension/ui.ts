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

/** A 16 px line icon. Paths are constants from this code, never user text. */
export function icon(...paths: string[]): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
export const PENCIL = 'M3 13l.6-2.8L10.8 3 13 5.2 5.8 12.4z';
const SIGN = { danger: ['M8 1.7a6.3 6.3 0 1 0 0 12.6A6.3 6.3 0 1 0 8 1.7z', 'M8 4.5v4.2M8 11.2v.1'], warn: ['M8 2L14.5 13.5h-13z', 'M8 6.5v3.2M8 11.7v.1'] };

function alertBox(kind: keyof typeof SIGN, text: string): HTMLElement {
  const a = h('div', `alert ${kind}`);
  a.append(icon(...SIGN[kind]), h('span', '', text));
  return a;
}

/** Shows what may go wrong with the text. onFix gets the corrected text. */
export function showChecks(box: HTMLElement, c: CheckResult, text: string, onFix: (t: string) => void, enter = false, secret = false): void {
  box.replaceChildren();
  if (c.tooLong) box.append(alertBox('danger', `Слишком длинный текст: ${c.chars.toLocaleString('ru')} символов, а можно до ${MAX_CHARS.toLocaleString('ru')}.`));
  if (c.tab) box.append(alertBox('warn', 'В тексте есть Tab. Он перейдёт в следующее поле или дополнит имя в терминале.'));
  if (c.bad.length) {
    const shown = c.bad.slice(0, 6).map(charName).join(', ') + (c.bad.length > 6 ? ' и другие' : '');
    const a = alertBox('danger', secret ? 'В тексте есть символы, которых нет в раскладке ВМ.' : `Этих символов нет в раскладке ВМ: ${shown}.`);
    if (c.fixable) {
      const b = h('button', 'link', 'Заменить похожими');
      b.addEventListener('click', () => onFix(fixLookalikes(text)));
      a.append(b);
    }
    box.append(a);
  }
  if (c.danger.length) box.append(alertBox('danger', `Осторожно: команда ${c.danger.join(', ')}.`));
  if (c.lines > 1) {
    box.append(alertBox('warn', `${plural(c.lines, 'строка', 'строки', 'строк')}. В терминале ${enter ? 'каждая строка' : 'каждая строка, кроме последней,'} выполнится сразу.`));
  }
}
