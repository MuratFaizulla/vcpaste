// Checks before typing (pure functions, unit tested).

import { untypeableChars } from './keystrokes';

const LOOKALIKE: Readonly<Record<string, string>> = {
  а: 'a', в: 'b', с: 'c', е: 'e', о: 'o', р: 'p', х: 'x', у: 'y', к: 'k', і: 'i', ѕ: 's', ј: 'j', һ: 'h',
  А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y', І: 'I',
  '“': '"', '”': '"', '„': '"', '«': '"', '»': '"', '‘': "'", '’': "'",
  '–': '-', '—': '-', '−': '-', '‑': '-', '…': '...', '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ',
  '\u200b': '', '\ufeff': '', '\u200e': '', '\u2060': '', '\u00ad': '',
};
delete (LOOKALIKE as Record<string, string>)['в']; // "в" does not look like "b"

/** Replaces look-alike letters, typographic quotes, dashes and invisible characters. */
export const fixLookalikes = (text: string): string => [...text].map(c => LOOKALIKE[c] ?? c).join('');

const DANGER: readonly [RegExp, string][] = [
  [/\brm\s+(-\S+\s+)*-(?=\S*[rR])\S+/, 'удаляет файлы вместе с папками'],
  [/\bmkfs(\.\w+)?\b|\bwipefs\b/, 'форматирует диск'],
  [/\bdd\b.*\bof=\/dev\//, 'пишет прямо на диск'],
  [/>\s*\/dev\/(sd|nvme|vd|xvd)/, 'пишет прямо на диск'],
  [/\b(shutdown|reboot|poweroff|halt)\b|\binit\s+[06]\b|\b(Restart|Stop)-Computer\b/i, 'выключает или перезагружает ВМ'],
  [/\bRemove-Item\b.*-Recurse|\b(del|erase)\s+.*\/s\b|\b(rd|rmdir)\s+.*\/s\b/i, 'удаляет файлы вместе с папками'],
  [/\bdiskpart\b|\bFormat-Volume\b|\bClear-Disk\b|\bformat\s+[a-z]:/i, 'меняет разделы диска'],
  [/\b(drop\s+(table|database)|truncate\s+table)\b/i, 'удаляет данные из базы'],
  [/:\(\)\s*\{.*\};\s*:/, 'перегружает систему'],
];

export interface CheckResult {
  lines: number;
  chars: number;
  /** Characters that are not on the VM keyboard layout. Typing is blocked. */
  bad: string[];
  /** True if fixLookalikes removes all or some of the bad characters. */
  fixable: boolean;
  danger: string[];
}

/** Clipboard text often ends with a line break: never press Enter because of it. */
export const trimEnd = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');

export function checkText(raw: string, layout: string): CheckResult {
  const text = trimEnd(raw);
  const bad = untypeableChars(text, layout);
  return {
    lines: text ? text.split('\n').length : 0,
    chars: [...text].length,
    bad,
    fixable: bad.some(c => c in LOOKALIKE),
    danger: [...new Set(DANGER.filter(([re]) => re.test(text)).map(([, why]) => why))],
  };
}

export const needsConfirm = (c: CheckResult): boolean => c.lines > 1 || c.bad.length > 0 || c.danger.length > 0;

/** Readable names for characters that are hard to see. */
export function charName(c: string): string {
  if (/\p{L}/u.test(c)) return /\p{Script=Cyrillic}/u.test(c) ? `${c} (русская)` : c;
  if (/[\s\p{C}]/u.test(c)) return `невидимый символ U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
  return c;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const a = n % 100, b = n % 10;
  return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many}`;
}
