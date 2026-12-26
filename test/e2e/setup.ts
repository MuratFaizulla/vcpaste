// Starts Chrome with the built extension and serves the pages without any network.

import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext, type FrameLocator, type Page, type Worker } from 'playwright';

export const VM = 'https://vcenter.test/ui/webconsole.html';
export const OTHER = 'https://other.test/';

export interface Env {
  cx: BrowserContext; sw: Worker; id: string; requests: string[]; errors: string[];
  open(url?: string): Promise<Page>;
  close(): Promise<void>;
}

export async function start(): Promise<Env> {
  const dir = await mkdtemp(join(tmpdir(), 'vcpaste-'));
  const ext = join(dir, 'ext');
  await cp(join(import.meta.dirname, '../../dist/extension'), ext, { recursive: true });
  // Chrome's permission question cannot be answered in a test, so vcenter.test is allowed up front
  const file = join(ext, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.host_permissions = ['https://vcenter.test/*'];
  await writeFile(file, JSON.stringify(manifest));

  const cx = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel: 'chromium', headless: true, viewport: { width: 900, height: 640 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const requests: string[] = [], errors: string[] = [];
  cx.on('request', r => requests.push(r.url()));
  cx.on('weberror', e => errors.push(String(e.error())));
  const vm = await readFile(join(import.meta.dirname, 'vm.html'), 'utf8');
  await cx.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    const isVm = url.hostname === 'vcenter.test' && url.pathname.endsWith('webconsole.html');
    return route.fulfill({
      contentType: 'text/html',
      headers: isVm ? { 'content-security-policy': "default-src 'self' 'unsafe-inline'; frame-src 'none'" } : {},
      body: isVm ? vm : '<!doctype html><title>page</title><input id="i">',
    });
  });
  const sw = cx.serviceWorkers()[0] ?? await cx.waitForEvent('serviceworker');
  for (let i = 0; i < 50; i++) {
    if (await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  await cx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://vcenter.test' });
  return {
    cx, sw, id: new URL(sw.url()).hostname, requests, errors,
    async open(url = VM) { const p = await cx.newPage(); await p.goto(url); return p; },
    async close() { await cx.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
}

export const copy = (p: Page, text: string): Promise<void> => p.evaluate(t => navigator.clipboard.writeText(t), text);
export const out = (p: Page): Promise<string> => p.evaluate('vm.out') as Promise<string>;
export const paste = async (p: Page): Promise<void> => { await p.focus('#mainCanvas'); await p.keyboard.press('Control+Shift+KeyV'); };
export const toast = (p: Page): Promise<string> => p.evaluate(() => document.getElementById('vcpaste-toast')?.shadowRoot?.querySelector('span')?.textContent ?? '');
export const button = (p: Page) => p.locator('#vcpaste-float button');
export const frame = (p: Page) => p.locator('#vcpaste-float iframe');
export const panel = (p: Page): FrameLocator => p.frameLocator('#vcpaste-float iframe');

export async function until(what: string, test: () => Promise<boolean>, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise(r => setTimeout(r, 50));
  }
}
export const pause = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

/** Text of the open toolbar popup. Playwright does not list it as a page, so it is read over CDP. */
export async function toolbarPopupText(p: Page): Promise<string> {
  const cdp = await p.context().newCDPSession(p);
  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const popup = targetInfos.find(t => t.url.endsWith('/popup.html'));
    if (!popup) return '';
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: popup.targetId, flatten: false });
    const answer = new Promise<string>(res => cdp.on('Target.receivedMessageFromTarget', m => res(m.message)));
    await cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText' } }) });
    return String(JSON.parse(await answer).result?.result?.value ?? '');
  } finally { await cdp.detach(); }
}
