// Command templates with fields: "ping {адрес:ip}", "nc -zv {адрес:ip} {порт:port=443}".
// Syntax: {name}, {name:type}, {name=default}, {name:type=default}. "{{" and "}}" are literal braces.
// "${VAR}" and "{print $1}" are shell syntax and stay as they are.

export type FieldType = 'text' | 'ip' | 'prefix' | 'port' | 'name';

export interface Field { name: string; type: FieldType; def: string }

interface TypeInfo { example: string; error: string; test: (v: string) => boolean }

const isIp = (v: string): boolean =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(v) && v.split('.').every(n => Number(n) <= 255 && String(Number(n)) === n);
const intIn = (v: string, lo: number, hi: number): boolean => /^\d{1,5}$/.test(v) && Number(v) >= lo && Number(v) <= hi;

export const TYPES: Record<FieldType, TypeInfo> = {
  text: { example: '', error: 'Заполните поле', test: v => v.length > 0 && !/[\r\n]/.test(v) },
  ip: { example: '10.0.0.15', error: 'Нужен IP, например 10.0.0.15', test: isIp },
  prefix: { example: '24', error: 'Число от 1 до 32', test: v => intIn(v, 1, 32) },
  port: { example: '443', error: 'Число от 1 до 65535', test: v => intIn(v, 1, 65535) },
  name: { example: 'nginx', error: 'Английские буквы, цифры и . _ - @, без пробелов', test: v => /^[A-Za-z0-9_][A-Za-z0-9_.@-]*$/.test(v) },
};

const TOKEN = /\{\{|\}\}|(?<!\$)\{(\p{L}[\p{L}\d _-]*)(?::(text|ip|prefix|port|name))?(?:=([^{}\r\n]*))?\}/gu;

/** Fields of a template, each name once, in order of appearance. */
export function parseFields(template: string): Field[] {
  const out: Field[] = [];
  for (const m of template.matchAll(TOKEN)) {
    const name = m[1]?.trim();
    if (!name || out.some(f => f.name === name)) continue;
    out.push({ name, type: (m[2] as FieldType | undefined) ?? 'text', def: m[3] ?? '' });
  }
  return out;
}

/** Error text for a value, or null if it is fine. */
export function fieldError(field: Field, value: string): string | null {
  return TYPES[field.type].test(value) ? null : TYPES[field.type].error;
}

export type Part = { text: string; field?: string };

/** Template split into plain text and field values (empty fields show their name). */
export function renderParts(template: string, values: Readonly<Record<string, string>>): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of template.matchAll(TOKEN)) {
    if (m.index > last) parts.push({ text: template.slice(last, m.index) });
    last = m.index + m[0].length;
    if (m[0] === '{{' || m[0] === '}}') { parts.push({ text: m[0][0] }); continue; }
    const name = m[1].trim();
    parts.push({ text: values[name] || name, field: name });
  }
  if (last < template.length) parts.push({ text: template.slice(last) });
  return parts;
}

export const render = (template: string, values: Readonly<Record<string, string>>): string =>
  renderParts(template, values).map(p => p.text).join('');
