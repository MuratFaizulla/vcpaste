// Functions injected into the console page with chrome.scripting.executeScript.
//
// They are serialized and run in the page's MAIN world, so each one must be
// self-contained: no imports, no references to anything outside the function.
// Only type imports are allowed (they disappear at build time).

import type { DetectResult, JobStatus, PageResult, WmksWidget } from './wmks';

/** Finds the console. Never receives the text. Runs in the page, so its result is not trusted. */
export function detectConsole(): DetectResult {
  // Same search in startJob and startKeyJob (injected functions cannot share code).
  // vCenter has a global jQuery. A page that bundles jQuery hides it, but jQuery 3 keeps
  // its data on the element itself, in properties named "jQuery<digits>".
  const widgetOf = (el: Element): WmksWidget | undefined => {
    const $ = window.jQuery;
    const own = Object.keys(el).filter(k => /^jQuery\d+$/.test(k)).map(k => (el as unknown as Record<string, unknown>)[k]);
    // jQuery.data() creates an entry for every element it is asked about
    const stores = $ && (!$.hasData || $.hasData(el)) ? [$.data(el), ...own] : own;
    return stores.flatMap(d => (d && typeof d === 'object' ? Object.values(d) : []))
      .find(v => !!v && typeof (v as WmksWidget).sendInputString === 'function') as WmksWidget | undefined;
  };
  // The widget normally sits on an element around the console's canvas
  const likely: Element[] = [];
  for (const canvas of document.querySelectorAll('canvas')) {
    for (let el: Element | null = canvas; el; el = el.parentElement) likely.push(el);
  }
  let widget: WmksWidget | undefined;
  for (const el of [...likely, ...document.querySelectorAll('*')]) if ((widget = widgetOf(el))) break;
  if (!widget) return { found: false };
  return { found: true, scanCodes: typeof widget._vncDecoder?.onKeyVScan === 'function', title: document.title };
}

/**
 * Starts sending the chunks one after another with a pause between them. The job runs
 * in the page, so it continues when the popup closes. Only one job at a time.
 * The chunks are kept in the page only until the job ends.
 */
export function startJob(page: string, title: string, chunks: string[], delayMs: number): JobStatus | PageResult {
  type Job = JobStatus & { timer?: ReturnType<typeof setTimeout>; chunks: string[] };
  const w = window as unknown as { __vcPasteJob?: Job };
  if (w.__vcPasteJob?.running) return { ok: false, msg: 'Текст уже печатается.' };
  // Same tab, same document, but the page may have switched to another VM
  if (location.href !== page || document.title.trim().slice(0, 80) !== title) return { ok: false, msg: 'В этом окне теперь другая ВМ. Ничего не напечатано.' };

  const widgetOf = (el: Element): WmksWidget | undefined => {
    const $ = window.jQuery;
    const own = Object.keys(el).filter(k => /^jQuery\d+$/.test(k)).map(k => (el as unknown as Record<string, unknown>)[k]);
    const stores = $ && (!$.hasData || $.hasData(el)) ? [$.data(el), ...own] : own;
    return stores.flatMap(d => (d && typeof d === 'object' ? Object.values(d) : []))
      .find(v => !!v && typeof (v as WmksWidget).sendInputString === 'function') as WmksWidget | undefined;
  };
  let widget: WmksWidget | undefined;
  for (const el of document.querySelectorAll('*')) if ((widget = widgetOf(el))) break;
  if (!widget) return { ok: false, msg: 'Консоль не найдена.' };
  const target = widget;

  const job: Job = { running: true, sent: 0, total: chunks.length, cancelled: false, chunks };
  w.__vcPasteJob = job;

  let hiddenSince: number | undefined;
  const step = (): void => {
    if (job.cancelled || job.sent >= job.total) {
      job.running = false;
      job.chunks = [];
      return;
    }
    if (location.href !== page) {
      job.error = 'Печать остановлена: в этом окне открылась другая ВМ. Проверьте, что успело напечататься.';
      job.running = false;
      job.chunks = [];
      return;
    }
    // Never type where nobody is looking: wait for the user, but not for long
    if (document.hidden) {
      hiddenSince ??= Date.now();
      if (Date.now() - hiddenSince > 30_000) {
        job.error = 'Печать остановлена: консоль была скрыта дольше 30 секунд. Проверьте, что успело напечататься.';
        job.running = false;
        job.chunks = [];
        return;
      }
      job.timer = setTimeout(step, 250);
      return;
    }
    hiddenSince = undefined;
    try {
      target.sendInputString(job.chunks[job.sent]);
      job.sent++;
      job.timer = setTimeout(step, delayMs);
    } catch (e) {
      job.error = e instanceof Error ? e.message : String(e);
      job.running = false;
      job.chunks = [];
    }
  };
  step();
  return { running: job.running, sent: job.sent, total: job.total, cancelled: false };
}

/** Progress of the current or last script job, null if there was none. */
export function jobStatus(): JobStatus | null {
  const job = (window as unknown as { __vcPasteJob?: JobStatus }).__vcPasteJob;
  if (!job) return null;
  return { running: job.running, sent: job.sent, total: job.total, cancelled: job.cancelled, error: job.error };
}

/** Stops the current script job after the chunk that is being sent. */
export function cancelJob(): JobStatus | null {
  type Job = JobStatus & { timer?: ReturnType<typeof setTimeout>; chunks?: string[]; strokes?: number[][] };
  const job = (window as unknown as { __vcPasteJob?: Job }).__vcPasteJob;
  if (!job) return null;
  if (job.running) {
    job.cancelled = true;
    if (job.timer) clearTimeout(job.timer);
    job.running = false;
    job.chunks = [];
    job.strokes = [];
  }
  return { running: job.running, sent: job.sent, total: job.total, cancelled: job.cancelled, error: job.error };
}

/**
 * Starts typing key strokes as raw scan codes with a pause between strokes. Each stroke
 * presses its keys in order and releases them in reverse order in one step, so no
 * modifier stays pressed between strokes, on cancel or on errors. Runs in the page,
 * so it continues when the popup closes. Only one job at a time.
 */
export function startKeyJob(page: string, title: string, strokes: number[][], delayMs: number): JobStatus | PageResult {
  type Job = JobStatus & { timer?: ReturnType<typeof setTimeout>; strokes: number[][] };
  const w = window as unknown as { __vcPasteJob?: Job };
  if (w.__vcPasteJob?.running) return { ok: false, msg: 'Текст уже печатается.' };
  // Same tab, same document, but the page may have switched to another VM
  if (location.href !== page || document.title.trim().slice(0, 80) !== title) return { ok: false, msg: 'В этом окне теперь другая ВМ. Ничего не напечатано.' };

  const widgetOf = (el: Element): WmksWidget | undefined => {
    const $ = window.jQuery;
    const own = Object.keys(el).filter(k => /^jQuery\d+$/.test(k)).map(k => (el as unknown as Record<string, unknown>)[k]);
    const stores = $ && (!$.hasData || $.hasData(el)) ? [$.data(el), ...own] : own;
    return stores.flatMap(d => (d && typeof d === 'object' ? Object.values(d) : []))
      .find(v => !!v && typeof (v as WmksWidget).sendInputString === 'function') as WmksWidget | undefined;
  };
  let widget: WmksWidget | undefined;
  for (const el of document.querySelectorAll('*')) if ((widget = widgetOf(el))) break;
  const decoder = widget?._vncDecoder;
  if (!decoder || typeof decoder.onKeyVScan !== 'function') return { ok: false, msg: 'Консоль не принимает коды клавиш.' };
  const vscan = decoder.onKeyVScan.bind(decoder);

  const job: Job = { running: true, sent: 0, total: strokes.length, cancelled: false, strokes };
  w.__vcPasteJob = job;

  const finish = (): void => { job.running = false; job.strokes = []; };
  // Release modifiers the guest may still see as held (Ctrl+Shift+V, or Alt+Tab while typing was paused)
  const release = (): void => { for (const code of [0x1d, 0x11d, 0x2a, 0x36, 0x38, 0x138]) { try { vscan(code, 0); } catch { /* ignore */ } } };
  let hiddenSince: number | undefined;
  const step = (): void => {
    if (job.cancelled || job.sent >= job.total) return finish();
    if (location.href !== page) {
      job.error = 'Печать остановлена: в этом окне открылась другая ВМ. Проверьте, что успело напечататься.';
      return finish();
    }
    // Never type where nobody is looking: wait for the user, but not for long
    if (document.hidden) {
      hiddenSince ??= Date.now();
      if (Date.now() - hiddenSince > 30_000) {
        job.error = 'Печать остановлена: консоль была скрыта дольше 30 секунд. Проверьте, что успело напечататься.';
        return finish();
      }
      job.timer = setTimeout(step, 250);
      return;
    }
    if (hiddenSince !== undefined) { hiddenSince = undefined; release(); }
    const stroke = job.strokes[job.sent];
    const pressed: number[] = [];
    try {
      for (const code of stroke) { vscan(code, 1); pressed.push(code); }
    } catch (e) {
      job.error = e instanceof Error ? e.message : String(e);
    } finally {
      for (const code of pressed.reverse()) { try { vscan(code, 0); } catch { /* ignore */ } }
    }
    if (job.error) return finish();
    job.sent++;
    job.timer = setTimeout(step, delayMs);
  };
  release();
  step();
  return { running: job.running, sent: job.sent, total: job.total, cancelled: false, error: job.error };
}
