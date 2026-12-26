// Finds the console in a tab and types into it. Used by popup, confirm window and background.

import { SCAN, textToStrokes } from './keystrokes';
import { convertText } from './layout';
import { cancelJob, detectConsole, jobStatus, startJob, startKeyJob } from './page';
import { SPEEDS, chunkText, type Speed } from './script';
import type { DetectResult, JobStatus, PageResult } from './wmks';

export interface Target { tabId: number; frameId: number; host: string; scanCodes: boolean }

export type FindResult = { target: Target } | { error: string; detail: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function findConsole(tabId: number): Promise<FindResult> {
  let results;
  try {
    results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: 'MAIN', func: detectConsole });
  } catch {
    return { error: 'Здесь консоли нет', detail: 'Откройте вкладку с консолью ВМ.' };
  }
  const hits = results.filter(r => (r.result as DetectResult | undefined)?.found);
  if (!hits.length) return { error: 'Консоль не найдена', detail: 'Откройте ВМ через Launch Web Console и дождитесь экрана.' };
  if (hits.length > 1) return { error: 'Найдено несколько консолей', detail: 'Откройте каждую в своей вкладке.' };
  const r = hits[0].result as DetectResult;
  return { target: { tabId, frameId: hits[0].frameId, host: r.host ?? '', scanCodes: !!r.scanCodes } };
}

const where = (t: Target) => ({ target: { tabId: t.tabId, frameIds: [t.frameId] }, world: 'MAIN' as const });

function unwrap(r: JobStatus | PageResult | undefined | null): JobStatus {
  if (!r) throw new Error('Консоль не ответила. Обновите вкладку.');
  if ('ok' in r) throw new Error(r.msg ?? 'Не получилось.');
  if (r.error) throw new Error(r.error);
  return r;
}

/** Starts typing. Throws if a character is not on the layout or the console refuses. */
export async function startTyping(t: Target, text: string, layout: string, speed: Speed): Promise<JobStatus> {
  if (t.scanCodes) return startStrokes(t, textToStrokes(text, layout).map(s => [...s]), SPEEDS[speed].strokeDelayMs);
  const [res] = await chrome.scripting.executeScript({ ...where(t), func: startJob, args: [chunkText(convertText(text, layout)), SPEEDS[speed].delayMs] });
  return unwrap(res?.result as JobStatus | PageResult | undefined);
}

export async function startStrokes(t: Target, strokes: number[][], delay: number): Promise<JobStatus> {
  const [res] = await chrome.scripting.executeScript({ ...where(t), func: startKeyJob, args: [strokes, delay] });
  return unwrap(res?.result as JobStatus | PageResult | undefined);
}

export async function getStatus(t: Target): Promise<JobStatus | null> {
  const [res] = await chrome.scripting.executeScript({ ...where(t), func: jobStatus });
  return (res?.result as JobStatus | null | undefined) ?? null;
}

export async function cancelTyping(t: Target): Promise<void> {
  await chrome.scripting.executeScript({ ...where(t), func: cancelJob });
}

/** Waits until typing ends, reporting progress. */
export async function waitForJob(t: Target, onProgress?: (s: JobStatus) => void): Promise<JobStatus> {
  for (;;) {
    const s = await getStatus(t);
    if (!s) throw new Error('Вкладка с консолью обновилась.');
    onProgress?.(s);
    if (!s.running) {
      if (s.error) throw new Error(s.error);
      return s;
    }
    await new Promise(r => setTimeout(r, 150));
  }
}

const CTRL = 0x1d, ALT = 0x38;
/** Special keys, as strokes of scan codes. */
export const KEYS: readonly { name: string; stroke: number[]; ask?: boolean }[] = [
  { name: 'Enter', stroke: [SCAN.Enter] },
  { name: 'Tab', stroke: [SCAN.Tab] },
  { name: 'Esc', stroke: [0x01] },
  { name: 'Ctrl+C', stroke: [CTRL, SCAN.KeyC] },
  { name: 'F2', stroke: [0x3c] },
  { name: 'F12', stroke: [0x58] },
  { name: 'Ctrl+Alt+Del', stroke: [CTRL, ALT, 0x153], ask: true },
];

export { message as errorMessage };
