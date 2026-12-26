// Handles Ctrl+Shift+V from content.ts and keeps the shortcut registered on allowed sites only.

import { checkText, needsConfirm, trimEnd } from './checks';
import type { PanelNews } from './content';
import type { ClipboardRequest } from './offscreen';
import { cancelTyping, errorMessage, findConsole, startTyping, waitForJob, type Target } from './sender';
import { loadSettings } from './settings';

export type PasteReply = { state: 'done' | 'cancelled' } | { state: 'confirm' } | { state: 'error'; msg: string };

/** What the confirm window gets and, once approved, sends back. */
export interface Confirmed { target: Target; text: string; original: string }

const SCRIPT_ID = 'hotkey';

async function allowedOrigins(): Promise<string[]> {
  return (await chrome.permissions.getAll()).origins ?? [];
}

let syncing: Promise<void> = Promise.resolve();
/** Registers content.js for the granted sites. Registrations are lost on extension updates. */
function syncHotkey(): Promise<void> {
  syncing = syncing.catch(() => undefined).then(async () => {
    const matches = await allowedOrigins();
    const old = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
    if (old.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
    if (matches.length) {
      await chrome.scripting.registerContentScripts([{ id: SCRIPT_ID, matches, js: ['content.js'], allFrames: true, runAt: 'document_start' }]);
    }
  });
  return syncing;
}

/** Makes the shortcut work in tabs that are already open. */
async function injectOpenTabs(origins: string[]): Promise<void> {
  if (!origins.length) return;
  for (const tab of await chrome.tabs.query({ url: origins })) {
    if (tab.id === undefined) continue;
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content.js'] }); } catch { /* protected or closed tab */ }
  }
}

chrome.runtime.onInstalled.addListener(() => { void syncHotkey().then(async () => injectOpenTabs(await allowedOrigins())); });
chrome.runtime.onStartup.addListener(() => { void syncHotkey(); });
chrome.permissions.onAdded.addListener(p => { void syncHotkey().then(() => injectOpenTabs(p.origins ?? [])); });
chrome.permissions.onRemoved.addListener(() => { void syncHotkey(); });

let queue: Promise<unknown> = Promise.resolve();
/** One request at a time: there can only be one offscreen document, and it is closed after each use. */
function clipboard(request: ClipboardRequest): Promise<unknown> {
  const next = queue.catch(() => undefined).then(async () => {
    if (!(await chrome.offscreen.hasDocument())) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['CLIPBOARD' as chrome.offscreen.Reason],
        justification: 'Прочитать буфер обмена после нажатия Ctrl+Shift+V',
      });
    }
    try {
      return await chrome.runtime.sendMessage(request);
    } finally {
      await chrome.offscreen.closeDocument().catch(() => undefined);
    }
  });
  queue = next;
  return next;
}

async function readClipboard(): Promise<string> {
  const text = await clipboard({ to: 'offscreen', op: 'read' });
  return typeof text === 'string' ? text : '';
}

/** Tells the console page what is going on. */
const tell = (t: Target, m: PanelNews): void => {
  void chrome.tabs.sendMessage(t.tabId, { to: 'content', ...m }, { documentId: t.documentId }).catch(() => undefined);
};

/** Types text that the user approved in the confirm window. Answers as soon as typing has started. */
async function typeConfirmed({ target, text, original }: Confirmed): Promise<{ error?: string }> {
  const settings = await loadSettings();
  try {
    // The confirm window is in front. Bring the console back, so the user sees where the text goes.
    const tab = await chrome.tabs.update(target.tabId, { active: true });
    if (tab) await chrome.windows.update(tab.windowId, { focused: true });
    await startTyping(target, text, settings.layout, settings.speed);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  tell(target, { type: 'typing' });
  void waitForJob(target, s => { if (s.running) tell(target, { type: 'progress' }); }).then(async end => {
    tell(target, end.cancelled ? { type: 'error', msg: 'Остановлено. Проверьте, что успело напечататься.' } : { type: 'done', msg: 'Напечатано.' });
    if (!end.cancelled && settings.clearClipboard) await clipboard({ to: 'offscreen', op: 'clear', text: original });
  }).catch(e => tell(target, { type: 'error', msg: errorMessage(e) }));
  return {};
}

const busy = new Set<number>();

async function paste(tabId: number): Promise<PasteReply> {
  if (busy.has(tabId)) return { state: 'error', msg: 'Текст уже печатается' };
  busy.add(tabId);
  try {
    const found = await findConsole(tabId);
    if ('error' in found) return { state: 'error', msg: found.error };
    const original = await readClipboard();
    const text = trimEnd(original);
    if (!text) return { state: 'error', msg: 'В буфере нет текста' };
    const settings = await loadSettings();
    const check = checkText(text, settings.layout);
    if (check.tooLong) return { state: 'error', msg: 'В буфере слишком длинный текст' };
    if (settings.confirmAlways || needsConfirm(check)) {
      // Session storage lives in memory only; the confirm window removes the entry at once
      const key = `pending-${crypto.randomUUID()}`;
      await chrome.storage.session.set({ [key]: { text, original, target: found.target } satisfies Confirmed });
      try {
        await chrome.windows.create({ url: `confirm.html#${key}`, type: 'popup', width: 500, height: 640 });
      } catch (e) {
        await chrome.storage.session.remove(key);
        throw e;
      }
      return { state: 'confirm' };
    }
    await startTyping(found.target, text, settings.layout, settings.speed);
    const end = await waitForJob(found.target);
    if (!end.cancelled && settings.clearClipboard) await clipboard({ to: 'offscreen', op: 'clear', text: original });
    return { state: end.cancelled ? 'cancelled' : 'done' };
  } catch (e) {
    return { state: 'error', msg: errorMessage(e) };
  } finally {
    busy.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((msg: { to?: string; type?: string; confirmed?: Confirmed }, sender, reply) => {
  const tabId = sender.tab?.id;
  if (msg?.to !== 'background' || sender.id !== chrome.runtime.id || tabId === undefined) return;
  if (msg.type === 'paste') { void paste(tabId).then(reply); return true; }
  if (msg.type === 'confirmed' && msg.confirmed && sender.url?.startsWith(chrome.runtime.getURL('confirm.html'))) {
    void typeConfirmed(msg.confirmed).then(reply);
    return true;
  }
  if (msg.type === 'hasConsole') {
    void findConsole(tabId).then(f => reply('target' in f && f.target.documentId === sender.documentId), () => reply(false));
    return true;
  }
  if (msg.type === 'cancel') {
    void findConsole(tabId).then(f => ('target' in f ? cancelTyping(f.target) : undefined)).then(() => reply(null), () => reply(null));
    return true;
  }
});
