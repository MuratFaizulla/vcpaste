// Functions injected into the console page with chrome.scripting.executeScript.
//
// They are serialized and run in the page's MAIN world, so each one must be
// self-contained: no imports, no references to anything outside the function.
// Only type imports are allowed (they disappear at build time).

import type { DetectResult, DiagnosticsReport, JobStatus, PageResult, WmksWidget } from './wmks';

/** Finds the console and reads the layout button. Never receives the text. */
export function detectConsole(): DetectResult {
  const $ = window.jQuery;
  if (!$) return { found: false, origin: location.origin };

  const isWidget = (v: unknown): boolean =>
    !!v && typeof (v as WmksWidget).sendInputString === 'function';

  const container = document.getElementById('container');
  let found = !!container && isWidget($.data(container, 'wmksNwmks'));
  if (!found) {
    outer: for (const el of document.querySelectorAll('*')) {
      for (const v of Object.values($.data(el) ?? {})) {
        if (isWidget(v)) { found = true; break outer; }
      }
    }
  }

  let scanCodes = false;
  if (found) {
    outer2: for (const el of document.querySelectorAll('*')) {
      for (const v of Object.values($.data(el) ?? {})) {
        const w = v as WmksWidget;
        if (isWidget(w)) { scanCodes = typeof w._vncDecoder?.onKeyVScan === 'function'; break outer2; }
      }
    }
  }

  const kb = document.getElementById('keyboard');
  const enforced = kb ? /^\s*stop/i.test(kb.textContent ?? '') : null;
  return { found, origin: location.origin, host: location.hostname, enforced, scanCodes };
}

/** Read-only report for troubleshooting. Never receives the text. */
export function diagnoseConsole(): DiagnosticsReport {
  const $ = window.jQuery;
  const report: DiagnosticsReport = {
    url: location.origin + location.pathname,
    jquery: $?.fn?.jquery ?? null,
    wmksGlobal: typeof (window as unknown as Record<string, unknown>).WMKS,
    iframes: document.querySelectorAll('iframe').length,
    instance: null,
    methods: [],
    layoutButton: null,
    keyboardLayoutId: null,
  };

  if ($) {
    outer: for (const el of document.querySelectorAll('*')) {
      for (const [key, value] of Object.entries($.data(el) ?? {})) {
        const widget = value as WmksWidget | undefined;
        if (!widget || typeof widget.sendInputString !== 'function') continue;
        report.instance = `${el.tagName}#${el.id} key=${key}`;
        for (const m in widget) {
          if (typeof (widget as unknown as Record<string, unknown>)[m] === 'function' &&
              /send|input|key|text|paste|layout/i.test(m)) report.methods.push(m);
        }
        try { report.keyboardLayoutId = widget.option?.('keyboardLayoutId') ?? null; } catch { /* ignore */ }
        break outer;
      }
    }
  }

  const kb = document.getElementById('keyboard');
  if (kb) {
    const label = (kb.textContent ?? '').trim();
    report.layoutButton = { label, enforced: /^\s*stop/i.test(label) };
  }
  return report;
}

/**
 * Starts sending the chunks one after another with a pause between them. The job runs
 * in the page, so it continues when the popup closes. Only one job at a time.
 * The chunks are kept in the page only until the job ends.
 */
export function startJob(chunks: string[], delayMs: number): JobStatus | PageResult {
  type Job = JobStatus & { timer?: ReturnType<typeof setTimeout>; chunks: string[] };
  const w = window as unknown as { __vcPasteJob?: Job };
  if (w.__vcPasteJob?.running) return { ok: false, msg: 'Текст уже печатается.' };

  const $ = window.jQuery;
  let widget: WmksWidget | null = null;
  if ($) {
    outer: for (const el of document.querySelectorAll('*')) {
      for (const v of Object.values($.data(el) ?? {})) {
        if (v && typeof (v as WmksWidget).sendInputString === 'function') { widget = v as WmksWidget; break outer; }
      }
    }
  }
  if (!widget) return { ok: false, msg: 'Консоль не найдена.' };
  const target = widget;

  const job: Job = { running: true, sent: 0, total: chunks.length, cancelled: false, chunks };
  w.__vcPasteJob = job;

  const step = (): void => {
    if (job.cancelled || job.sent >= job.total) {
      job.running = false;
      job.chunks = [];
      return;
    }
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
export function startKeyJob(strokes: number[][], delayMs: number): JobStatus | PageResult {
  type Job = JobStatus & { timer?: ReturnType<typeof setTimeout>; strokes: number[][] };
  const w = window as unknown as { __vcPasteJob?: Job };
  if (w.__vcPasteJob?.running) return { ok: false, msg: 'Текст уже печатается.' };

  const $ = window.jQuery;
  let widget: WmksWidget | null = null;
  if ($) {
    outer: for (const el of document.querySelectorAll('*')) {
      for (const v of Object.values($.data(el) ?? {})) {
        if (v && typeof (v as WmksWidget).sendInputString === 'function') { widget = v as WmksWidget; break outer; }
      }
    }
  }
  const decoder = widget?._vncDecoder;
  if (!decoder || typeof decoder.onKeyVScan !== 'function') return { ok: false, msg: 'Консоль не принимает коды клавиш.' };
  const vscan = decoder.onKeyVScan.bind(decoder);

  const job: Job = { running: true, sent: 0, total: strokes.length, cancelled: false, strokes };
  w.__vcPasteJob = job;

  const finish = (): void => { job.running = false; job.strokes = []; };
  const step = (): void => {
    if (job.cancelled || job.sent >= job.total) return finish();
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
  // Release modifiers the guest may still see as held (e.g. from the Ctrl+Shift+V shortcut)
  for (const code of [0x1d, 0x11d, 0x2a, 0x36, 0x38, 0x138]) { try { vscan(code, 0); } catch { /* ignore */ } }
  step();
  return { running: job.running, sent: job.sent, total: job.total, cancelled: false, error: job.error };
}
