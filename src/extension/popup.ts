import { checkText, needsConfirm, trimEnd } from './checks';
import type { PanelNews } from './content';
import { filterCommands, type Command } from './library';
import { cancelTyping, errorMessage, findConsole, getStatus, startTyping, waitForJob, type Target } from './sender';
import { loadSettings, updateCommands, type Settings } from './settings';
import { TYPES, fieldError, networkErrors, normalize, parseFields, render, renderParts } from './template';
import { $, PENCIL, h, icon, showChecks } from './ui';

/** True inside the floating panel of the console page, false in the toolbar popup. */
const embedded = window.top !== window;

let settings: Settings;
let target: Target | null = null;
let running = false;
let group: string | null = null;
let current: Command | null = null;

const text = $<HTMLTextAreaElement>('text');
const enter = $<HTMLInputElement>('enter');

// ---------- Typing ----------

function note(msg: string, kind: 'ok' | 'err' | 'work'): void {
  $('job').hidden = false;
  $('job').dataset.kind = kind;
  $('jobText').textContent = msg;
  $('jobBar').hidden = $('stop').hidden = kind !== 'work';
}

function requireTarget(): Target | null {
  if (!target) { note('Сначала откройте вкладку с консолью ВМ.', 'err'); return null; }
  if (running) return null;
  return target;
}

/** Tells the console page to fold the panel or show a notice. */
function tell(m: PanelNews): void {
  if (embedded && target) void chrome.tabs.sendMessage(target.tabId, { to: 'content', ...m }, { documentId: target.documentId }).catch(() => undefined);
}

async function follow(t: Target, start: () => Promise<unknown>): Promise<boolean> {
  running = true;
  try {
    await start();
    tell({ type: 'typing' });
    note('Печатаю…', 'work');
    const end = await waitForJob(t, s => {
      const bar = $<HTMLProgressElement>('jobBar');
      bar.max = Math.max(1, s.total);
      bar.value = s.sent;
      if (s.running) tell({ type: 'progress' });
    });
    const msg = end.cancelled ? 'Остановлено. Проверьте, что успело напечататься.' : 'Напечатано.';
    note(msg, end.cancelled ? 'err' : 'ok');
    tell({ type: end.cancelled ? 'error' : 'done', msg });
    if (embedded) { $('job').hidden = true; if (!end.cancelled && !$('detail').hidden) { show('home'); openTab('tabCmds'); } }
    return !end.cancelled;
  } catch (e) {
    note(errorMessage(e), 'err');
    tell({ type: 'error', msg: errorMessage(e) });
    void connect(); // the page may show another VM now: show its name
    return false;
  } finally {
    running = false;
  }
}

async function type(value: string): Promise<boolean> {
  const t = requireTarget();
  return !!t && follow(t, () => startTyping(t, value, settings.layout, settings.speed));
}

$('stop').addEventListener('click', () => { if (target) void cancelTyping(target); });

// ---------- Tabs ----------

const TABS = [['tabPaste', 'paste'], ['tabCmds', 'cmds']] as const;
function openTab(id: string): void {
  for (const [tab, panel] of TABS) {
    const on = tab === id;
    $(tab).setAttribute('aria-selected', String(on));
    $(tab).tabIndex = on ? 0 : -1;
    $(panel).hidden = !on;
  }
  void chrome.storage.session.set({ tab: id });
  if (id === 'tabPaste') text.focus();
  if (id === 'tabCmds') $('search').focus();
}
TABS.forEach(([tab], i) => {
  $(tab).addEventListener('click', () => openTab(tab));
  $(tab).addEventListener('keydown', e => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(i + step + TABS.length) % TABS.length][0];
    openTab(next);
    $(next).focus();
  });
});

function show(view: 'home' | 'detail' | 'edit'): void {
  for (const v of ['home', 'detail', 'edit']) $(v).hidden = v !== view;
  if (!running) $('job').hidden = true;
}

// ---------- Paste ----------

function refreshPaste(): void {
  const c = checkText(text.value, settings.layout);
  showChecks($('checks'), c, text.value, t => { text.value = t; refreshPaste(); }, enter.checked, $<HTMLInputElement>('hide').checked);
  $('send').textContent = c.danger.length ? 'Всё равно напечатать' : 'Напечатать';
  $('send').classList.toggle('risk', c.danger.length > 0);
}
text.addEventListener('input', refreshPaste);
enter.addEventListener('change', refreshPaste);
$('hide').addEventListener('change', () => { text.classList.toggle('masked', $<HTMLInputElement>('hide').checked); refreshPaste(); });
// A hidden text is most likely a password: do not keep it in a panel nobody uses
let forget: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('blur', () => {
  clearTimeout(forget);
  if ($<HTMLInputElement>('hide').checked) forget = setTimeout(() => { text.value = ''; refreshPaste(); }, 60_000);
});
window.addEventListener('focus', () => clearTimeout(forget));
$('fromClip').addEventListener('click', async () => {
  try {
    text.value = trimEnd(await navigator.clipboard.readText());
    if (!text.value) note('В буфере нет текста.', 'err');
  } catch { note('Не получилось прочитать буфер. Нажмите Ctrl+V в поле.', 'err'); }
  refreshPaste();
});
$('send').addEventListener('click', async () => {
  const value = trimEnd(text.value);
  if (!value) { note('Вставьте текст в поле.', 'err'); text.focus(); return; }
  const pressEnter = enter.checked;
  enter.checked = false; // the panel stays open: the next text must not get an Enter by surprise
  if (await type(value + (pressEnter ? '\n' : ''))) text.value = '';
  refreshPaste();
});
text.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('send').click(); }
});

// ---------- Command list ----------

function highlighted(node: HTMLElement, template: string, values: Record<string, string>): void {
  node.replaceChildren(...renderParts(template, values).map(p => (p.field ? h('mark', values[p.field] ? 'set' : '', p.text) : document.createTextNode(p.text))));
}

function drawList(): void {
  const names = [...new Set(settings.commands.map(c => c.group))];
  if (group && !names.includes(group)) group = null;
  $('groups').replaceChildren(...[null, ...names].map(g => {
    const b = h('button', '', g ?? 'Все');
    b.setAttribute('aria-pressed', String(g === group));
    b.addEventListener('click', () => { group = g; drawList(); });
    return b;
  }));
  const found = filterCommands(settings.commands, $<HTMLInputElement>('search').value, group);
  $('list').replaceChildren(...found.map(cmd => {
    const row = h('div', 'cmd');
    const b = h('button', 'item');
    const change = h('button', 'pen');
    change.title = 'Изменить';
    change.append(icon(PENCIL));
    change.setAttribute('aria-label', `Изменить: ${cmd.name}`);
    change.addEventListener('click', () => { current = cmd; openEdit(cmd); });
    const code = h('code');
    b.title = cmd.template; // the list may cut a long command
    highlighted(code, cmd.template, Object.fromEntries(parseFields(cmd.template).map(f => [f.name, ''])));
    b.append(h('span', 'name', cmd.name), code);
    b.addEventListener('click', () => choose(cmd));
    row.append(b, change);
    return row;
  }));
  $('count').textContent = `Команд: ${found.length}`;
  if (!found.length) $('list').append(h('p', 'empty', 'Такой команды нет. Её можно добавить.'));
}
$('search').addEventListener('input', drawList);
$('search').addEventListener('keydown', e => {
  if (e.key === 'Enter') (document.querySelector('#list .item') as HTMLElement | null)?.click();
});

// ---------- One command ----------

const fieldInputs = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('#dFields input')];
const values = (): Record<string, string> => {
  const fields = parseFields(current?.template ?? '');
  return Object.fromEntries(fieldInputs().map((input, i) => [input.name, normalize(fields[i]?.type ?? 'text', input.value)]));
};

function drawPreview(): void {
  if (!current) return;
  highlighted($('dPreview'), current.template, values());
  const c = checkText(render(current.template, values()), settings.layout);
  // Empty fields show their Russian name, so letters are checked on submit only
  showChecks($('dChecks'), { ...c, bad: [] }, '', () => undefined);
  $('dSend').textContent = c.danger.length ? 'Всё равно напечатать' : 'Напечатать';
  $('dSend').classList.toggle('risk', c.danger.length > 0);
}

/** Simple commands are typed at once, the rest are shown first. Enter is never pressed. */
function choose(cmd: Command): void {
  const text = render(cmd.template, {});
  // The list cuts long commands: show those in full first
  if (cmd.template.length > 50 || parseFields(cmd.template).length || needsConfirm(checkText(text, settings.layout))) openCommand(cmd);
  else void type(text);
}

function openCommand(cmd: Command): void {
  current = cmd;
  $('dName').textContent = cmd.name;
  $('dFields').replaceChildren(...parseFields(cmd.template).map((f, i) => {
    const box = h('div', 'field');
    const label = h('label', '', f.name) as HTMLLabelElement;
    const input = h('input') as HTMLInputElement;
    const err = h('div', 'error');
    label.htmlFor = input.id = `f${i}`;
    err.id = `f${i}e`;
    err.setAttribute('aria-live', 'polite');
    input.name = f.name;
    input.value = f.def;
    input.placeholder = TYPES[f.type].example;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-describedby', err.id);
    input.addEventListener('input', () => { err.textContent = ''; input.removeAttribute('aria-invalid'); drawPreview(); });
    box.append(label, input, err);
    return box;
  }));
  show('detail');
  drawPreview();
  (fieldInputs().find(i => !i.value) ?? $('dSend')).focus();
}

$('dForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!current) return;
  let first: HTMLInputElement | null = null;
  const fields = parseFields(current.template);
  const all = values();
  const network = networkErrors(fields, all);
  fieldInputs().forEach((input, i) => {
    const value = all[input.name];
    const bad = checkText(value, settings.layout).bad;
    const err = fieldError(fields[i], value) ?? (bad.length ? `Нет в раскладке ВМ: ${bad.join(' ')}` : network[input.name] ?? null);
    $(`f${i}e`).textContent = err ?? '';
    if (err) { input.setAttribute('aria-invalid', 'true'); first ??= input; }
  });
  if (first) { (first as HTMLInputElement).focus(); return; }
  void type(render(current.template, values()));
});
$('dBack').addEventListener('click', () => { show('home'); openTab('tabCmds'); });

// ---------- Edit ----------

let editing: Command | null = null;
function openEdit(cmd: Command | null): void {
  editing = cmd;
  $('eTitle').textContent = cmd ? 'Изменить команду' : 'Новая команда';
  $<HTMLInputElement>('eName').value = cmd?.name ?? '';
  $<HTMLInputElement>('eGroup').value = cmd?.group ?? group ?? '';
  $<HTMLTextAreaElement>('eTpl').value = cmd?.template ?? '';
  $('eGroups').replaceChildren(...[...new Set(settings.commands.map(c => c.group))].map(g => new Option(g, g)));
  $('eDelete').hidden = !cmd;
  $('eDelete').textContent = 'Удалить';
  $('eError').textContent = '';
  drawFieldNames();
  show('edit');
  $('eName').focus();
}
function drawFieldNames(): void {
  const names = parseFields($<HTMLTextAreaElement>('eTpl').value).map(f => f.name);
  $('eFields').textContent = names.length ? `Будут поля: ${names.join(', ')}.` : '';
}
$('eTpl').addEventListener('input', drawFieldNames);
$('eForm').addEventListener('input', () => { $('eError').textContent = ''; });
$('add').addEventListener('click', () => openEdit(null));
$('dEdit').addEventListener('click', () => openEdit(current));
$('eBack').addEventListener('click', () => { if (editing) openCommand(editing); else { show('home'); openTab('tabCmds'); } });
$('eForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $<HTMLInputElement>('eName').value.trim();
  const template = trimEnd($<HTMLTextAreaElement>('eTpl').value);
  if (!name || !template.trim()) { $('eError').textContent = 'Заполните название и команду.'; return; }
  const cmd: Command = { id: editing?.id ?? crypto.randomUUID(), name, group: $<HTMLInputElement>('eGroup').value.trim() || 'Мои', template };
  settings.commands = await updateCommands(now => (now.some(c => c.id === cmd.id) ? now.map(c => (c.id === cmd.id ? cmd : c)) : [...now, cmd]));
  drawList();
  openCommand(cmd);
});
$('eDelete').addEventListener('click', async () => {
  if ($('eDelete').textContent === 'Удалить') { $('eDelete').textContent = 'Точно удалить?'; return; }
  settings.commands = await updateCommands(now => now.filter(c => c.id !== editing?.id));
  drawList();
  show('home');
  openTab('tabCmds');
});

// ---------- Start ----------

$('options').addEventListener('click', () => { void chrome.runtime.openOptionsPage().then(() => (embedded ? tell({ type: 'collapse' }) : window.close())); });
$('collapse').addEventListener('click', () => tell({ type: 'collapse' }));
document.addEventListener('keydown', e => { if (embedded && e.key === 'Escape') tell({ type: 'collapse' }); });

/** Any site can put popup.html into a frame, so only sites the user allowed may show it. */
async function mayShow(): Promise<boolean> {
  // A web page may also open popup.html in its own tab or window; the toolbar popup has no tab
  if (!embedded) return !(await chrome.tabs.getCurrent());
  const origins = [...location.ancestorOrigins];
  if (!origins.length || origins.some(o => !o.startsWith('https://'))) return false;
  return chrome.permissions.contains({ origins: origins.map(o => `https://${new URL(o).hostname}/*`) });
}

async function offerHotkey(host: string): Promise<void> {
  const origins = [`https://${host}/*`];
  if (await chrome.permissions.contains({ origins })) return;
  $('hotkeyText').textContent = `Ctrl+Shift+V на ${host} пока выключен.`;
  $('hotkey').hidden = false;
  // The popup may close while Chrome asks; background.ts reacts to permissions.onAdded
  $('hotkeyOn').addEventListener('click', async () => {
    if (await chrome.permissions.request({ origins })) { $('hotkey').hidden = true; note('Готово: Ctrl+Shift+V работает в консоли.', 'ok'); }
  });
}

/** Finds the console of this tab and shows its name. */
async function connect(): Promise<void> {
  const id = embedded ? (await chrome.tabs.getCurrent())?.id : (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (id === undefined) return;
  const found = await findConsole(id);
  if ('error' in found) {
    target = null;
    $('target').dataset.kind = 'none';
    $('tState').textContent = '';
    $('tTitle').textContent = found.error;
    $('tDetail').textContent = found.detail;
    return;
  }
  target = found.target;
  $('target').dataset.kind = 'ready';
  $('tTitle').textContent = $('tTitle').title = target.vm || target.host;
  $('tDetail').textContent = target.vm ? target.host : '';
  $('tState').textContent = 'Консоль готова';
}

async function init(): Promise<void> {
  if (!(await mayShow())) { document.body.replaceChildren(); return; }
  document.body.classList.toggle('embedded', embedded);
  document.body.classList.add('shown');
  $('collapse').hidden = !embedded;
  settings = await loadSettings();
  // The panel stays open for hours: follow changes from other tabs and the options page
  chrome.storage.onChanged.addListener((_, area) => {
    if (area === 'local') void loadSettings().then(s => { settings = s; drawList(); refreshPaste(); });
  });
  drawList();
  refreshPaste();
  const { tab } = await chrome.storage.session.get('tab') as { tab?: string };
  openTab(TABS.some(([t]) => t === tab) ? tab! : embedded ? 'tabCmds' : 'tabPaste');

  await connect();
  if (target && (await getStatus(target))?.running) void follow(target, async () => undefined);
  if (target) void offerHotkey((target as Target).host);
  // The panel stays in the page: check the VM again each time it is opened
  if (embedded) window.addEventListener('focus', () => { if (!running) void connect(); });
}
void init();
