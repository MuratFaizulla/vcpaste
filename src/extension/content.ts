// Runs only on sites the user allowed. Catches Ctrl+Shift+V and shows a short notice.
// It never sees the clipboard text.

import type { PasteReply } from './background';

const w = window as unknown as { __vcPasteLoaded?: boolean };
if (!w.__vcPasteLoaded) {
  w.__vcPasteLoaded = true;

  let host: HTMLElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const toast = (text: string, kind: 'work' | 'ok' | 'err', stop?: () => void): void => {
    clearTimeout(hideTimer);
    host?.remove();
    host = document.createElement('div');
    host.id = 'vcpaste-toast';
    const root = host.attachShadow({ mode: 'open' });
    const css = document.createElement('style');
    css.textContent = `:host{all:initial;position:fixed;z-index:2147483647;right:20px;bottom:20px}
      div{display:flex;align-items:center;gap:12px;max-width:360px;padding:10px 14px;border-radius:3px;background:#1b2a32;color:#fff;
      font:14px/1.4 Ubuntu,"Segoe UI",system-ui,sans-serif;border:1px solid #4a5c67}
      i{width:8px;height:16px;flex:none;background:${kind === 'err' ? '#f8876f' : kind === 'ok' ? '#8bd36a' : '#49afd9'}}
      button{font:inherit;color:#1b2a32;background:#fff;border:0;border-radius:3px;padding:4px 10px;cursor:pointer}
      button:focus-visible{outline:2px solid #49afd9;outline-offset:2px}`;
    const box = document.createElement('div');
    box.setAttribute('role', 'status');
    const label = document.createElement('span');
    label.textContent = text;
    box.append(document.createElement('i'), label);
    if (stop) {
      const b = document.createElement('button');
      b.textContent = 'Стоп';
      b.addEventListener('click', stop);
      box.append(b);
    }
    root.append(css, box);
    document.documentElement.append(host);
    if (kind !== 'work') hideTimer = setTimeout(() => host?.remove(), kind === 'err' ? 5000 : 2000);
  };

  let active = false;

  /** Resolves when Ctrl and Shift are released, so the guest does not see Ctrl+<letter>. */
  const released = (): Promise<void> => new Promise(done => {
    const finish = (): void => {
      clearTimeout(limit);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('blur', finish);
      done();
    };
    const onKey = (e: KeyboardEvent): void => { if (!e.ctrlKey && !e.shiftKey && !e.metaKey) setTimeout(finish, 30); };
    const limit = setTimeout(finish, 3000);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('blur', finish);
  });

  const run = async (): Promise<void> => {
    active = true;
    try {
      await released();
      // Only show "typing" if it takes a moment
      const slow = setTimeout(() => toast('Печатаю…', 'work', () => { void chrome.runtime.sendMessage({ to: 'background', type: 'cancel' }); }), 400);
      let r: PasteReply;
      try { r = await chrome.runtime.sendMessage({ to: 'background', type: 'paste' }) as PasteReply; } finally { clearTimeout(slow); }
      if (r.state === 'confirm') host?.remove();
      else if (r.state === 'error') toast(r.msg, 'err');
      else if (r.state === 'cancelled') toast('Остановлено', 'err');
      else toast(`Напечатано, символов: ${r.chars}`, 'ok');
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
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!active && !e.repeat) void run();
  }, true);
}
