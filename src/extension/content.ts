// Runs only on sites the user allowed. Catches Ctrl+Shift+V and shows the floating
// button with the command panel. It never sees the clipboard text.

import type { PasteReply } from './background';

/** Messages from the panel (popup.html inside the iframe). */
export type PanelNews = { type: 'typing' | 'progress' | 'collapse' } | { type: 'done' | 'error'; msg: string };
type PanelMessage = PanelNews & { to: 'content' };

const w = window as unknown as { __vcPasteLoaded?: boolean };
if (!w.__vcPasteLoaded) {
  w.__vcPasteLoaded = true;

  const FONT = '14px/1.4 Ubuntu,"Segoe UI",system-ui,sans-serif';
  const cancel = (): void => { void chrome.runtime.sendMessage({ to: 'background', type: 'cancel' }).catch(() => undefined); };

  const svgNode = (tag: string, attrs: Record<string, string>): SVGElement => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  // ---------- Notices ----------

  let toastHost: HTMLElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const hideToast = (): void => { clearTimeout(hideTimer); toastHost?.remove(); toastHost = null; };

  const toast = (text: string, kind: 'work' | 'ok' | 'err', stop?: () => void): void => {
    hideToast();
    toastHost = document.createElement('div');
    toastHost.id = 'vcpaste-toast';
    const root = toastHost.attachShadow({ mode: 'open' });
    const css = document.createElement('style');
    css.textContent = `:host{all:initial;position:fixed;z-index:2147483647;left:50%;bottom:20px;transform:translateX(-50%)}
      div{display:flex;align-items:center;gap:12px;min-height:44px;box-sizing:border-box;max-width:380px;padding:5px 14px;border-radius:3px;background:#1b2a32;color:#fff;font:${FONT};border:1px solid #4a5c67}
      svg{width:18px;height:18px;flex:none;fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;stroke:${kind === 'err' ? '#f8876f' : kind === 'ok' ? '#85c81a' : '#49afd9'}}
      button{font:500 12px/1 Ubuntu,"Segoe UI",system-ui,sans-serif;letter-spacing:.05em;text-transform:uppercase;color:#49afd9;background:none;border:1px solid #49afd9;border-radius:3px;height:32px;padding:0 14px;cursor:pointer}
      button:hover{background:#324f61;color:#fff}button:focus-visible{outline:2px solid #fff;outline-offset:2px}
      @media (prefers-reduced-motion:no-preference){.work{animation:turn 1s linear infinite}}@keyframes turn{to{transform:rotate(1turn)}}`;
    const box = document.createElement('div');
    box.setAttribute('role', 'status');
    const label = document.createElement('span');
    label.textContent = text;
    const sign = svgNode('svg', { viewBox: '0 0 16 16', class: kind, 'aria-hidden': 'true' });
    sign.append(svgNode('path', { d: kind === 'work' ? 'M8 1.7a6.3 6.3 0 1 0 6.3 6.3' : 'M8 1.7a6.3 6.3 0 1 0 0 12.6A6.3 6.3 0 1 0 8 1.7z' }));
    if (kind !== 'work') sign.append(svgNode('path', { d: kind === 'ok' ? 'M5 8.2l2.1 2.1L11 6' : 'M8 4.5v4.2M8 11.2v.1' }));
    box.append(sign, label);
    if (stop) {
      const b = document.createElement('button');
      b.textContent = 'Стоп';
      b.addEventListener('click', stop);
      box.append(b);
    }
    root.append(css, box);
    document.documentElement.append(toastHost);
    if (kind !== 'work') hideTimer = setTimeout(hideToast, kind === 'err' ? 5000 : 2000);
  };

  let slow: ReturnType<typeof setTimeout> | undefined;
  /** Shows "typing" with a stop button, but only if it takes a moment. */
  const typing = (): void => { clearTimeout(slow); slow = setTimeout(() => toast('Печатаю… Esc остановит', 'work', cancel), 400); };

  // ---------- Ctrl+Shift+V ----------

  /**
   * While text is being typed, keys from the keyboard would mix with it (Ctrl + a typed letter is
   * a shortcut in the guest). They are held back, Esc stops. The panel renews its lock all the time,
   * so the keyboard cannot stay locked if the panel disappears.
   */
  let float: { host: HTMLElement; button: HTMLButtonElement; frame: HTMLIFrameElement } | null = null;
  let lockedUntil = 0;
  // A click into another field would send the rest of a password there
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'touchstart']) {
    window.addEventListener(type, e => {
      if (Date.now() >= lockedUntil || (toastHost && e.composedPath().includes(toastHost)) || (float && e.composedPath().includes(float.host))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true, passive: false });
  }
  window.addEventListener('keydown', e => {
    if (!e.isTrusted || Date.now() >= lockedUntil) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape' && !e.repeat) cancel();
  }, true);

  let active = false;

  /** True once Ctrl and Shift are released, so the guest does not see Ctrl+<letter>. False if they are held too long. */
  const released = (): Promise<boolean> => new Promise(done => {
    const finish = (ok = true): void => {
      clearTimeout(limit);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('blur', onBlur);
      done(ok);
    };
    // The user may have gone to another console. A keyboard layout switch only takes the focus for a moment.
    const onBlur = (): void => { setTimeout(() => finish(document.hasFocus()), 300); };
    const onKey = (e: KeyboardEvent): void => { if (e.isTrusted && !e.ctrlKey && !e.shiftKey && !e.metaKey) setTimeout(() => finish(), 30); };
    const limit = setTimeout(() => finish(false), 3000);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('blur', onBlur);
  });

  const run = async (): Promise<void> => {
    active = true;
    try {
      if (!(await released())) { toast('Не напечатано. Отпустите Ctrl и Shift и нажмите ещё раз', 'err'); return; }
      typing();
      lockedUntil = Infinity;
      let r: PasteReply;
      try { r = await chrome.runtime.sendMessage({ to: 'background', type: 'paste' }) as PasteReply; } finally { clearTimeout(slow); lockedUntil = 0; }
      if (r.state === 'confirm') hideToast();
      else if (r.state === 'error') toast(r.msg, 'err');
      else if (r.state === 'cancelled') toast('Остановлено', 'err');
      else toast('Напечатано.', 'ok');
    } catch {
      toast('Расширение обновилось. Перезагрузите вкладку.', 'err');
    } finally {
      active = false;
    }
  };

  // isTrusted: the page itself must not be able to trigger a clipboard read.
  // code, not key: works with a Russian or Kazakh layout on the PC.
  window.addEventListener('keydown', e => {
    if (!e.isTrusted || e.code !== 'KeyV' || !e.shiftKey || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    // Other pages of vCenter keep the normal shortcut
    if (!document.querySelector('canvas')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!active && !e.repeat) void run();
  }, true);

  // ---------- Floating button and panel ----------

  const SIZE = 44, GAP = 8, EDGE = 12;
  let pos: { x: number; y: number } | null = null; // 0..1 of the free space, so it survives resizing
  let before: HTMLElement | null = null;

  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, Math.max(lo, hi)));

  const place = (): void => {
    if (!float) return;
    const { x, y } = pos ?? { x: 1, y: 1 };
    const left = EDGE + x * Math.max(0, innerWidth - SIZE - 2 * EDGE);
    const top = EDGE + y * Math.max(0, innerHeight - SIZE - 2 * EDGE);
    Object.assign(float.button.style, { left: `${left}px`, top: `${top}px` });
    const below = top + SIZE / 2 < innerHeight / 2;
    const room = below ? innerHeight - (top + SIZE + GAP) - EDGE : top - GAP - EDGE;
    const width = Math.min(440, innerWidth - 2 * EDGE), height = clamp(room, 200, 540);
    Object.assign(float.frame.style, {
      width: `${width}px`, height: `${height}px`,
      left: `${clamp(left + SIZE - width, EDGE, innerWidth - width - EDGE)}px`,
      top: `${below ? top + SIZE + GAP : top - GAP - height}px`,
    });
  };

  const isOpen = (): boolean => !!float && !float.frame.hidden;

  const setOpen = (open: boolean): void => {
    if (!float || open === isOpen()) return;
    if (open) {
      before = document.activeElement as HTMLElement | null;
      if (!float.frame.src) float.frame.src = chrome.runtime.getURL('popup.html');
    }
    float.frame.hidden = !open;
    float.button.setAttribute('aria-expanded', String(open));
    place();
    if (open) float.frame.focus();
    else before?.focus({ preventScroll: true }); // back to the console, so the user can press Enter
  };

  const createFloat = (): void => {
    if (float) return;
    const host = document.createElement('div');
    host.id = 'vcpaste-float';
    const root = host.attachShadow({ mode: 'open' });
    const css = document.createElement('style');
    css.textContent = `:host{all:initial}[hidden]{display:none!important}
      button,iframe{position:fixed;z-index:2147483646;box-sizing:border-box}
      button{width:${SIZE}px;height:${SIZE}px;padding:6px;border:1px solid #4a5c67;border-radius:4px;background:#1b2a32;cursor:grab;touch-action:none;box-shadow:0 1px 4px rgba(0,0,0,.6)}
      button:hover{border-color:#49afd9}
      button:active{cursor:grabbing}button svg{display:block;width:100%;height:100%;pointer-events:none}
      button:focus-visible{outline:2px solid #fff;outline-offset:1px}
      iframe{border:1px solid #4a5c67;border-radius:4px;background:#1b2a32;box-shadow:0 4px 18px rgba(0,0,0,.5);color-scheme:light dark}
      iframe.drag{pointer-events:none}`;
    const button = document.createElement('button');
    button.title = 'vCPaste: нажмите, чтобы открыть, или перетащите';
    button.setAttribute('aria-label', 'Открыть или свернуть vCPaste');
    button.setAttribute('aria-expanded', 'false');
    // Same picture as icons/logo.svg: a page may forbid images from other addresses
    const svg = svgNode('svg', { viewBox: '192 124 960 960', 'aria-hidden': 'true' });
    const LOGO: [string, Record<string, string>][] = [
      ['rect', { fill: '#ffffff', stroke: '#ffffff', 'stroke-width': '60', 'stroke-linejoin': 'round', x: '262', y: '301', width: '730', height: '741', rx: '90' }],
      ['rect', { fill: '#ffffff', stroke: '#ffffff', 'stroke-width': '60', 'stroke-linejoin': 'round', x: '408', y: '262', width: '438', height: '139', rx: '38' }],
      ['path', { fill: '#ffffff', stroke: '#ffffff', 'stroke-width': '60', 'stroke-linejoin': 'round', d: 'M487 270V262A143 143 0 0 1 767 262V270Z' }],
      ['rect', { fill: '#ffffff', stroke: '#ffffff', 'stroke-width': '60', 'stroke-linejoin': 'round', x: '372', y: '540', width: '690', height: '530', rx: '80' }],
      ['rect', { fill: '#1b2a32', x: '262', y: '301', width: '730', height: '741', rx: '90' }],
      ['rect', { x: '340', y: '380', width: '574', height: '580', rx: '24', fill: '#ffffff' }],
      ['rect', { fill: '#1b2a32', x: '408', y: '262', width: '438', height: '160', rx: '38' }],
      ['path', { fill: '#1b2a32', d: 'M487 270V262A143 143 0 0 1 767 262V270Z' }],
      ['rect', { x: '330', y: '498', width: '774', height: '614', rx: '110', fill: '#ffffff' }],
      ['rect', { x: '382', y: '550', width: '670', height: '510', rx: '70', fill: '#1b2a32' }],
      ['path', { d: 'M490 684L632 800L490 916', fill: 'none', stroke: '#ffffff', 'stroke-width': '84', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
      ['rect', { x: '690', y: '874', width: '230', height: '84', rx: '20', fill: '#49b8ea' }],
    ];
    svg.append(...LOGO.map(([tag, attrs]) => svgNode(tag, attrs)));
    button.append(svg);
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'vCPaste';

    let drag: { dx: number; dy: number; x0: number; y0: number; moved: boolean } | null = null;
    let suppressClick = false;
    button.addEventListener('pointerdown', e => {
      suppressClick = false;
      if (e.button !== 0) return;
      const r = button.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false };
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the console
    button.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
      drag.moved = true;
      frame.classList.add('drag');
      pos = {
        x: clamp((e.clientX - drag.dx - EDGE) / Math.max(1, innerWidth - SIZE - 2 * EDGE), 0, 1),
        y: clamp((e.clientY - drag.dy - EDGE) / Math.max(1, innerHeight - SIZE - 2 * EDGE), 0, 1),
      };
      place();
    });
    const drop = (): void => {
      if (drag?.moved) { suppressClick = true; void chrome.storage.local.set({ floatPos: pos }).catch(() => undefined); }
      drag = null;
      frame.classList.remove('drag');
    };
    button.addEventListener('pointerup', drop);
    button.addEventListener('pointercancel', drop);
    button.addEventListener('click', e => {
      if (!e.isTrusted || suppressClick) { suppressClick = false; return; }
      if (!chrome.runtime?.id) { toast('Расширение обновилось. Перезагрузите вкладку.', 'err'); return; }
      setOpen(!isOpen());
    });
    // The console must not get clicks and keys meant for the button
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'wheel', 'keydown', 'keyup', 'keypress']) {
      host.addEventListener(t, e => e.stopPropagation());
    }
    root.append(css, frame, button);
    float = { host, button, frame };
    document.documentElement.append(host);
    place();
  };

  window.addEventListener('resize', place);

  let enabled = false;
  let watching = false;
  /** Adds the button once this frame has a console (it appears a moment after loading). */
  const watch = async (): Promise<void> => {
    if (watching) return;
    watching = true;
    // No canvas, no console: the check is cheap on all other pages of vCenter
    for (let i = 0; enabled && !float; i++) {
      if (!document.hidden && document.querySelector('canvas')) {
        try {
          if (await chrome.runtime.sendMessage({ to: 'background', type: 'hasConsole' }) === true && enabled) createFloat();
        } catch { break; }
      }
      if (!float) await new Promise(r => setTimeout(r, i < 40 ? 1500 : 10_000));
    }
    watching = false;
  };
  const apply = (on: boolean): void => {
    if (on === enabled) return;
    enabled = on;
    if (on) void watch();
    else { float?.host.remove(); float = null; }
  };

  void chrome.storage.local.get(['floating', 'floatPos']).then(s => {
    const p = s.floatPos as { x?: unknown; y?: unknown } | undefined;
    if (typeof p?.x === 'number' && typeof p.y === 'number') pos = { x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) };
    apply(s.floating !== false);
  });
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.floating) apply(c.floating.newValue !== false); });

  chrome.runtime.onMessage.addListener((m: PanelMessage) => {
    if (m?.to !== 'content') return;
    if (m.type === 'typing') { setOpen(false); typing(); }
    if (m.type === 'typing' || m.type === 'progress') lockedUntil = Date.now() + 3000;
    if (m.type === 'collapse') setOpen(false);
    if (m.type === 'done' || m.type === 'error') { clearTimeout(slow); lockedUntil = 0; toast(m.msg, m.type === 'done' ? 'ok' : 'err'); }
  });
}
