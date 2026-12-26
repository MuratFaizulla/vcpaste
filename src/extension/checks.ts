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
  [/\brm\s[^\n;|&]{0,300}?(?:(?<=\s)-[a-zA-Z]*[rR]|--recursive)/, 'удаляет файлы вместе с папками'],
  [/\bmkfs(\.\w+)?\b|\bwipefs\b|\bshred\b/, 'форматирует диск'],
  [/\bdd\s[^\n]{0,300}?\bof=\/dev\//, 'пишет прямо на диск'],
  [/>\s*\/dev\/(sd|nvme|vd|xvd)/, 'пишет прямо на диск'],
  [/\b(shutdown|reboot(?!=R\b)|poweroff|halt)\b|\binit\s+[06]\b|\b(Restart|Stop)-Computer\b/i, 'выключает или перезагружает ВМ'],
  [/\bRemove-Item\b[^\n]{0,300}?-Recurse|\b(del|erase|rd|rmdir)\s[^\n]{0,300}?\/s\b/i, 'удаляет файлы вместе с папками'],
  [/\bdiskpart\b|\bFormat-Volume\b|\bClear-Disk\b|\bformat\s+[a-z]:/i, 'меняет разделы диска'],
  [/\b(drop\s+(table|database)|truncate\s+table)\b/i, 'удаляет данные из базы'],
  [/:\(\)\s*\{[^\n]{0,100}?\};\s*:/, 'перегружает систему'],
  [/\b(curl|wget|iwr|Invoke-WebRequest)\s[^\n]{0,500}?\|\s*(sudo\s+)?(ba|z|da)?sh\b|\b(iex|Invoke-Expression)\b/i, 'скачивает и сразу запускает чужой код'],
  [/\biptables\s+(-F|--flush)|\bnft\s+flush\b|\bcrontab\s+-r\b/, 'сбрасывает настройки'],
];

/** Longer text is most likely in the clipboard by mistake, and would take minutes to type. */
export const MAX_CHARS = 20_000;

export interface CheckResult {
  lines: number;
  chars: number;
  /** Longer than MAX_CHARS. Typing is blocked. */
  tooLong: boolean;
  /** Has a Tab: jumps to the next field in a form, completes a name in a shell. */
  tab: boolean;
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
  const tooLong = text.length > MAX_CHARS;
  if (tooLong) return { lines: 0, chars: text.length, tooLong, tab: false, bad: [], fixable: false, danger: [] };
  const bad = untypeableChars(text, layout);
  return {
    lines: text ? text.split('\n').length : 0,
    chars: [...text].length,
    tooLong,
    tab: text.includes('\t'),
    bad,
    fixable: bad.some(c => c in LOOKALIKE),
    danger: [...new Set(DANGER.filter(([re]) => re.test(text)).map(([, why]) => why))],
  };
}

/** One word without spaces: may be a password, so it is not shown on screen at once. */
export const maybeSecret = (text: string): boolean => /^\S{4,128}$/.test(trimEnd(text));

export const needsConfirm = (c: CheckResult): boolean => c.tooLong || c.tab || c.lines > 1 || c.bad.length > 0 || c.danger.length > 0;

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
