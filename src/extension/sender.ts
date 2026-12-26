// Finds the console in a tab and types into it. Used by popup, confirm window and background.

import { MAX_CHARS } from './checks';
import { textToStrokes } from './keystrokes';
import { convertText } from './layout';
import { cancelJob, detectConsole, jobStatus, startJob, startKeyJob } from './page';
import { SPEEDS, chunkText, type Speed } from './script';
import type { DetectResult, JobStatus, PageResult } from './wmks';

/**
 * One loaded console page. documentId, not frameId: after a reload or a switch to another
 * VM in the same tab the old target stops working, so text cannot reach the wrong VM.
 */
export interface Target { tabId: number; documentId: string; /** Address of the page: another VM has another one. */ page: string; host: string; vm: string; scanCodes: boolean }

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
  const { documentId } = hits[0];
  try {
    // The page can fake what detectConsole returns, so the host is read in the isolated world
    const [own] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [documentId] }, func: () => [location.hostname, location.href] });
    const [host, page] = own?.result ?? [];
    if (!host || !page) throw new Error('gone');
    return { target: { tabId, documentId, page, host, vm: String(r.title ?? '').trim().slice(0, 80), scanCodes: r.scanCodes === true } };
  } catch {
    return { error: 'Страница изменилась', detail: 'Откройте окно ещё раз.' };
  }
}

/** Runs a function from page.ts in the console page. */
async function inPage<A extends unknown[], R>(t: Target, func: (...args: A) => R, ...args: A): Promise<R | undefined> {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: t.tabId, documentIds: [t.documentId] }, world: 'MAIN', func, args });
    return res?.result as R | undefined;
  } catch {
    throw new Error('Страница с консолью изменилась или закрыта. Ничего больше не напечатано.');
  }
}

function unwrap(r: JobStatus | PageResult | undefined | null): JobStatus {
  if (!r) throw new Error('Консоль не ответила. Обновите вкладку.');
  if ('ok' in r) throw new Error(r.msg ?? 'Не получилось.');
  if (r.error) throw new Error(r.error);
  return r;
}

/** Starts typing. Throws if a character is not on the layout or the console refuses. */
export async function startTyping(t: Target, text: string, layout: string, speed: Speed): Promise<JobStatus> {
  if (text.length > MAX_CHARS + 1) throw new Error('Слишком длинный текст.');
  if (t.scanCodes) return unwrap(await inPage(t, startKeyJob, t.page, t.vm, textToStrokes(text, layout).map(s => [...s]), SPEEDS[speed].strokeDelayMs));
  return unwrap(await inPage(t, startJob, t.page, t.vm, chunkText(convertText(text, layout)), SPEEDS[speed].delayMs));
}

export async function getStatus(t: Target): Promise<JobStatus | null> {
  return (await inPage(t, jobStatus)) ?? null;
}

export async function cancelTyping(t: Target): Promise<void> {
  await inPage(t, cancelJob);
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

export { message as errorMessage };
