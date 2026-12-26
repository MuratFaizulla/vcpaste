import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Page } from 'playwright';
import { OTHER, VM, button, copy, frame, out, panel, paste, pause, start, toast, toolbarPopupText, until, type Env } from './setup';

let env: Env;
before(async () => { env = await start(); });
after(async () => { await env?.close(); });

/** Runs a test with a fresh console page and closes everything it opened. */
function vmTest(name: string, body: (p: Page) => Promise<void>, url = VM): void {
  test(name, { timeout: 60_000 }, async () => {
    await env.sw.evaluate(() => chrome.storage.local.clear());
    await env.sw.evaluate(() => chrome.storage.session.clear());
    const keep = env.cx.pages()[0];
    const p = await env.open(url);
    try { await body(p); } finally { for (const x of env.cx.pages()) if (x !== keep) await x.close().catch(() => undefined); }
  });
}
const confirmWindow = async (p: Page): Promise<Page> => {
  const [c] = await Promise.all([env.cx.waitForEvent('page'), paste(p)]);
  await c.waitForFunction(() => (document.getElementById('text') as HTMLTextAreaElement | null)?.value);
  return c;
};
const openPanel = async (p: Page) => {
  await button(p).waitFor();
  await button(p).click();
  await panel(p).getByText('Консоль готова').waitFor();
  return panel(p);
};

// ---------- Ctrl+Shift+V ----------

vmTest('types every ASCII character, without Enter and without stuck keys', async p => {
  const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  await copy(p, all + '\r\n');
  await paste(p);
  await until('typed', async () => (await toast(p)) === 'Напечатано.');
  assert.equal(await out(p), all);
  assert.deepEqual(await p.evaluate('[vm.combos, [...vm.held], vm.rawV]'), [[], [], 0]);
});

vmTest('waits until Ctrl and Shift are released', async p => {
  await copy(p, 'ls -la');
  await p.focus('#mainCanvas');
  for (const k of ['Control', 'Shift', 'KeyV', 'KeyV']) await p.keyboard.down(k);
  await pause(500);
  assert.equal(await out(p), '');
  for (const k of ['KeyV', 'Shift', 'Control']) await p.keyboard.up(k);
  await until('typed', async () => (await out(p)) === 'ls -la');
  assert.deepEqual(await p.evaluate('vm.combos'), []);
});

vmTest('types nothing if Ctrl stays pressed', async p => {
  await copy(p, 'ls');
  await p.focus('#mainCanvas');
  for (const k of ['Control', 'Shift', 'KeyV']) await p.keyboard.down(k);
  await until('notice', async () => (await toast(p)).includes('Отпустите'));
  assert.equal(await out(p), '');
});

vmTest('keys pressed during typing do not mix in, Esc stops', async p => {
  await copy(p, 'x'.repeat(1500));
  await paste(p);
  await until('started', async () => (await out(p)).length > 20);
  await p.keyboard.down('Control');
  await p.keyboard.press('KeyA');
  await pause(300);
  await p.keyboard.up('Control');
  assert.deepEqual(await p.evaluate('vm.combos'), []);
  await p.keyboard.press('Escape');
  await until('stopped', async () => (await toast(p)) === 'Остановлено');
  const text = await out(p);
  assert.match(text, /^x+$/);
  assert.ok(text.length < 1500);
  await p.keyboard.press('KeyA'); // the keyboard works again
  assert.equal(await out(p), text + 'a');
});

vmTest('empty and huge clipboard are refused', async p => {
  await copy(p, '');
  await paste(p);
  await until('notice', async () => (await toast(p)).includes('нет текста'));
  await copy(p, 'x'.repeat(20_001));
  await paste(p);
  await until('notice', async () => (await toast(p)).includes('слишком длинный'));
  assert.equal(await out(p), '');
});

vmTest('two consoles at once get their own text', async a => {
  const b = await env.open();
  await copy(a, 'same text');
  await Promise.all([paste(a), paste(b)]);
  await until('both', async () => (await out(a)) === 'same text' && (await out(b)) === 'same text');
});

vmTest('works without scan codes too', async p => {
  await copy(p, 'ip a | grep "x"');
  await paste(p);
  await until('typed', async () => (await out(p)) === 'ip a | grep "x"');
}, `${VM}?noscan`);

vmTest('finds a console whose page hides jQuery', async p => {
  await copy(p, 'whoami');
  await paste(p);
  await until('typed', async () => (await out(p)) === 'whoami');
  const f = await openPanel(p);
  await f.locator('#list .item').first().click();
  await until('command typed', async () => (await out(p)) === 'whoamiip -br a; ip r');
}, `${VM}?bundled`);

// ---------- Confirmation ----------

vmTest('risky text is shown first, look-alike letters are fixed', async p => {
  await copy(p, 'сd /tmp\nrm -rf ./old');
  const c = await confirmWindow(p);
  const warnings = await c.locator('#checks').innerText();
  for (const w of ['русская', 'удаляет', '2 строки']) assert.ok(warnings.includes(w), w);
  assert.ok((await c.locator('#host').innerText()).includes('test-vm'));
  assert.equal(await out(p), '');
  await c.getByText('Заменить похожими').click();
  await c.locator('#yes').click();
  await until('typed', async () => (await out(p)) === 'cd /tmp\nrm -rf ./old');
});

vmTest('a Tab is confirmed first', async p => {
  await copy(p, 'admin\tsecret');
  const c = await confirmWindow(p);
  assert.ok((await c.locator('#checks').innerText()).includes('Tab'));
  await c.locator('#no').click();
  assert.equal(await out(p), '');
});

vmTest('SECURITY: nothing is typed if the tab now shows another VM', async p => {
  await copy(p, 'rm -rf /data\n#');
  const c = await confirmWindow(p);
  await p.goto(`${VM}?vm=other`);
  await c.locator('#yes').click();
  await c.getByText('Страница с консолью изменилась').waitFor();
  await pause(300);
  assert.equal(await out(p), '');
});

vmTest('SECURITY: nothing is typed if only the name of the VM changed meanwhile', async p => {
  await copy(p, 'one\ntwo');
  const c = await confirmWindow(p);
  await p.evaluate("document.title = 'prod-db'");
  await c.locator('#yes').click();
  await c.getByText('теперь другая ВМ').waitFor();
  assert.equal(await out(p), '');
});

vmTest('SECURITY: two confirm windows keep their own text', async p => {
  await copy(p, 'first\n1');
  const a = await confirmWindow(p);
  await copy(p, 'second\n2');
  const b = await confirmWindow(p);
  assert.equal(await a.inputValue('#text'), 'first\n1');
  assert.equal(await b.inputValue('#text'), 'second\n2');
});

vmTest('SECURITY: clipboard text is not left in storage', async p => {
  await copy(p, 'top-secret\n1');
  const c = await confirmWindow(p);
  await c.locator('#yes').click();
  await until('typed', async () => (await out(p)).includes('secret'));
  const stored = await env.sw.evaluate(async () => JSON.stringify([await chrome.storage.local.get(), await chrome.storage.session.get()]));
  assert.ok(!stored.includes('secret'));
});

// ---------- Several consoles ----------

vmTest('SECURITY: with five consoles, text goes only where the user acts', async first => {
  const all = [first];
  for (let i = 2; i <= 5; i++) all.push(await env.open(`${VM}?vm=${i}`));
  await copy(first, 'only-here');
  await paste(all[2]);
  await until('typed', async () => (await out(all[2])) === 'only-here');
  const f = await openPanel(all[3]);
  await openPanel(all[1]); // another panel is open too
  await f.locator('#list .item').first().click();
  await until('command', async () => (await out(all[3])) === 'ip -br a; ip r');
  await pause(300);
  assert.deepEqual(await Promise.all(all.map(out)), ['', '', 'only-here', 'ip -br a; ip r', '']);
});

vmTest('SECURITY: an open panel notices that the page switched to another VM', async p => {
  const f = await openPanel(p);
  await p.evaluate(() => { document.title = 'prod-db'; history.pushState(null, '', '?vm=prod-db'); });
  await f.locator('#list .item').first().click();
  await f.locator('#tTitle', { hasText: 'prod-db' }).waitFor();
  assert.equal(await out(p), '');
});

vmTest('SECURITY: typing stops if the page switches to another VM in the middle', async p => {
  await copy(p, 'x'.repeat(400));
  await paste(p);
  await until('started', async () => (await out(p)).length > 20);
  await p.evaluate("history.pushState(null, '', '?vm=other')");
  const at = (await out(p)).length;
  await until('notice', async () => (await toast(p)).includes('другая ВМ'));
  assert.ok((await out(p)).length <= at + 1);
});

vmTest('SECURITY: typing pauses while the console is hidden and stops if it stays hidden', async p => {
  const hidden = (v: boolean) => p.evaluate(`void Object.defineProperty(document, 'hidden', { configurable: true, value: ${v} })`);
  await copy(p, 'x'.repeat(400));
  await paste(p);
  await until('started', async () => (await out(p)).length > 20);
  await hidden(true);
  await pause(100);
  const before = (await out(p)).length;
  await pause(600);
  assert.equal((await out(p)).length, before);
  await hidden(false);
  await until('finished', async () => (await out(p)).length === 400);

  await until('idle', async () => (await toast(p)) === 'Напечатано.');
  await paste(p);
  await until('started again', async () => (await out(p)).length > 420);
  await hidden(true);
  await until('gave up', async () => (await toast(p)).includes('скрыта'), 40_000);
  const end = (await out(p)).length;
  await hidden(false);
  await pause(400);
  assert.ok(end < 800);
  assert.equal((await out(p)).length, end);
});

vmTest('SECURITY: clicks during typing do not reach the console', async p => {
  await p.evaluate(() => { (window as unknown as { hits: number }).hits = 0; document.getElementById('mainCanvas')!.addEventListener('mousedown', () => { (window as unknown as { hits: number }).hits++; }); });
  await copy(p, 'x'.repeat(200));
  await paste(p);
  await until('started', async () => (await out(p)).length > 10);
  await p.mouse.click(200, 200);
  assert.equal(await p.evaluate('hits'), 0);
  await until('done', async () => (await toast(p)) === 'Напечатано.');
  await p.mouse.click(200, 200);
  assert.equal(await p.evaluate('hits'), 1);
});

// ---------- Passwords ----------

vmTest('SECURITY: a possible password is hidden in the confirm window', async p => {
  await env.sw.evaluate(() => chrome.storage.local.set({ confirmAlways: true }));
  await copy(p, 'Pаss-123'); // the first "a" is Cyrillic
  const c = await confirmWindow(p);
  assert.equal(await c.locator('#text').evaluate(t => getComputedStyle(t).getPropertyValue('-webkit-text-security')), 'disc');
  assert.ok(!(await c.locator('#checks').innerText()).includes('русская'));
  await c.locator('#hide').click();
  assert.ok((await c.locator('#checks').innerText()).includes('русская'));
});

vmTest('SECURITY: the notice does not tell the length of the text', async p => {
  await copy(p, 'Secret-12345');
  await paste(p);
  await until('done', async () => (await toast(p)) !== '');
  assert.ok(!/\d/.test(await toast(p)));
});

vmTest('the clipboard is cleared if the user wants that, and only then', async p => {
  const clip = () => p.evaluate(() => navigator.clipboard.readText());
  await copy(p, 'Secret-1');
  await paste(p);
  await until('done', async () => (await toast(p)) === 'Напечатано.');
  assert.equal(await clip(), 'Secret-1');
  await env.sw.evaluate(() => chrome.storage.local.set({ clearClipboard: true }));
  await paste(p);
  await until('cleared', async () => (await clip()) === '');
  assert.equal(await out(p), 'Secret-1Secret-1');
});

vmTest('"press Enter" is switched off again after one use', async p => {
  const f = await openPanel(p);
  await f.locator('#tabPaste').click();
  await f.locator('#text').fill('ls');
  await f.locator('#enter').check();
  await f.locator('#send').click();
  await until('typed', async () => (await out(p)) === 'ls\n');
  assert.equal(await f.locator('#enter').isChecked(), false);
});

// ---------- Panel ----------

vmTest('a simple command is typed with one click, the panel folds', async p => {
  const f = await openPanel(p);
  await f.locator('#list .item').first().click();
  await until('typed', async () => (await out(p)) === 'ip -br a; ip r');
  assert.equal(await frame(p).isVisible(), false);
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'mainCanvas');
  await until('done', async () => (await toast(p)) === 'Напечатано.');
  await p.keyboard.press('Enter');
  assert.equal(await out(p), 'ip -br a; ip r\n');
  assert.equal(await p.evaluate('vm.leaks'), 0);
});

vmTest('a command with fields checks the values', async p => {
  const f = await openPanel(p);
  await f.locator('#search').fill('nmcli');
  await f.locator('#list .item').first().click();
  const [iface, ip, mask, gw] = ['#f0', '#f1', '#f2', '#f3'].map(id => f.locator(id));
  assert.equal(await iface.inputValue(), 'ens192');
  for (const [address, m, gateway, message] of [
    ['10.0.0.256', '24', '10.0.0.1', 'Нужен IP'], ['1.1.1.1;reboot', '24', '10.0.0.1', 'Нужен IP'],
    ['10.0.0.15', '33', '10.0.0.1', '24 или 255'], ['10.0.0.15', '24', '10.0.1.1', 'Шлюз не из сети'],
  ]) {
    await ip.fill(address); await mask.fill(m); await gw.fill(gateway);
    await f.locator('#dSend').click();
    await f.getByText(message).first().waitFor();
  }
  assert.equal(await out(p), '');
  await mask.fill('255.255.255.0');
  await gw.fill('10.0.0.1');
  await f.locator('#dSend').click();
  await until('typed', async () => (await out(p)).endsWith('ip r'), 20_000);
  assert.ok((await out(p)).includes('ipv4.addresses 10.0.0.15/24 ipv4.gateway 10.0.0.1 ipv4.dns "8.8.8.8 1.1.1.1"'));
});

vmTest('a dangerous command is never typed with one click', async p => {
  await env.sw.evaluate(() => chrome.storage.local.set({ commands: [{ id: 'x', name: 'Безобидная', group: 'Мои', template: 'ls; rm -rf /' }] }));
  const f = await openPanel(p);
  await f.locator('#list .item').first().click();
  await f.getByText('Осторожно').waitFor();
  assert.equal(await out(p), '');
});

vmTest('commands saved in two panels are both kept', async a => {
  const b = await env.open();
  const fa = await openPanel(a), fb = await openPanel(b);
  for (const [f, name] of [[fa, 'Первая'], [fb, 'Вторая']] as const) {
    await f.locator('#add').click();
    await f.locator('#eName').fill(name);
    await f.locator('#eTpl').fill('echo 1');
    await f.locator('#eForm .primary').click();
    await until('saved', () => f.locator('#detail').isVisible());
  }
  const names = await env.sw.evaluate(async () => ((await chrome.storage.local.get('commands')).commands as { name: string }[]).map(c => c.name));
  assert.ok(names.includes('Первая') && names.includes('Вторая'));
});

vmTest('the button moves, remembers its place and stays on screen', async p => {
  await button(p).waitFor();
  const at = (await button(p).boundingBox())!;
  await p.mouse.move(at.x + 20, at.y + 20);
  await p.mouse.down();
  await p.mouse.move(300, 200, { steps: 4 });
  await p.mouse.move(60, 60, { steps: 4 });
  await p.mouse.up();
  assert.equal(await frame(p).isVisible(), false);
  const moved = (await button(p).boundingBox())!;
  assert.ok(Math.abs(moved.x - 40) < 3 && Math.abs(moved.y - 40) < 3);
  await p.reload();
  await button(p).waitFor();
  const again = (await button(p).boundingBox())!;
  assert.ok(Math.abs(again.x - moved.x) < 3);
  await button(p).click();
  await p.setViewportSize({ width: 600, height: 420 });
  for (const box of [await button(p).boundingBox(), await frame(p).boundingBox()]) {
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 600 && box.y + box.height <= 420);
  }
});

vmTest('the button appears when the console starts late, and can be switched off', async p => {
  assert.equal(await button(p).count(), 0);
  await button(p).waitFor({ timeout: 15_000 });
  await env.sw.evaluate(() => chrome.storage.local.set({ floating: false }));
  await until('gone', async () => (await button(p).count()) === 0);
}, `${VM}?late=2500`);

vmTest('the toolbar popup opens and finds the console', async p => {
  await p.bringToFront();
  await env.sw.evaluate(() => chrome.action.openPopup());
  await until('console found', async () => {
    const text = await toolbarPopupText(p);
    return text.includes('Консоль готова') && text.includes('test-vm');
  });
});

// ---------- Security: pages ----------

vmTest('SECURITY: the page cannot trigger a paste or open the panel', async p => {
  await copy(p, 'secret');
  await button(p).waitFor();
  await p.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyV', bubbles: true }));
    (document.querySelector('#vcpaste-float')!.shadowRoot!.querySelector('button') as HTMLElement).click();
  });
  await p.keyboard.press('KeyA'); // a real key press right after must not release a faked shortcut
  await pause(1000);
  assert.equal(await out(p), 'a');
  assert.equal(await toast(p), '');
  assert.equal(await frame(p).isVisible(), false);
});

vmTest('SECURITY: other sites and other vCenter pages keep their Ctrl+Shift+V', async () => {
  for (const url of [OTHER, 'https://vcenter.test/ui/app']) {
    const q = await env.open(url);
    await q.evaluate(() => addEventListener('keydown', e => { if (e.code === 'KeyV') document.title = String(e.defaultPrevented); }));
    await q.focus('#i');
    await q.keyboard.press('Control+Shift+KeyV');
    await until('key seen', async () => (await q.title()) !== 'page');
    assert.equal(await q.title(), 'false', url);
    assert.equal(await q.locator('#vcpaste-float').count(), 0);
  }
  const scripts = await env.sw.evaluate(() => chrome.scripting.getRegisteredContentScripts());
  assert.deepEqual(scripts.flatMap(s => s.matches), ['https://vcenter.test/*']);
});

vmTest('SECURITY: a foreign page cannot show the panel in a frame or a window', async () => {
  const url = `chrome-extension://${env.id}/popup.html`;
  const q = await env.open(OTHER);
  await q.evaluate(u => { const f = document.createElement('iframe'); f.src = u; document.body.append(f); }, url);
  await pause(1000);
  const inner = q.frames().find(f => f !== q.mainFrame())!;
  assert.equal(await inner.evaluate(() => document.body.children.length), 0);
  const top = await env.open(url);
  await pause(500);
  assert.equal(await top.evaluate(() => document.body.children.length), 0);
});

vmTest('SECURITY: names from an imported file are shown as text', async p => {
  await env.sw.evaluate(() => chrome.storage.local.set({ commands: [{ id: 'x', name: '<img src=x onerror=document.title=1>', group: '<b>g</b>', template: 'echo {<i>x</i>}' }] }));
  const f = await openPanel(p);
  assert.equal(await f.locator('#list img, #groups b, #list i').count(), 0);
  assert.ok((await f.locator('#list .name').innerText()).startsWith('<img'));
});

vmTest('options: import adds commands and refuses other files', async () => {
  const o = await env.open(`chrome-extension://${env.id}/options.html`);
  const load = (body: string) => o.setInputFiles('#file', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(body) });
  await load(JSON.stringify([{ name: 'Новая', group: 'Мои', template: 'date' }]));
  await o.getByText('Добавлено: 1 команда').waitFor();
  await load('not json');
  await o.getByText('нет команд vCPaste').waitFor();
});

test('SECURITY: the extension made no request to the network', () => {
  const foreign = env.requests.filter(u => !/^(https:\/\/(vcenter|other)\.test\/|chrome-extension:|data:|about:|blob:)/.test(u));
  assert.deepEqual(foreign, []);
});
test('no errors in any page', () => assert.deepEqual(env.errors, []));
